import * as SecureStore from 'expo-secure-store';
import * as React from 'react';
import { AppState as Lifecycle } from 'react-native';
import { client, type Session, SignedOut, signIn as requestSession, Unavailable } from './api';
import { openDb, platform } from './native';
import { syncer } from './sync/engine';
import { Store } from './sync/store';

const KEY = 'session';

export interface SyncState {
  connection: 'unknown' | 'online' | 'offline';
  syncing: boolean;
  waiting: number;
  conflicts: number;
  problems: number;
  error: string | null;
}

const idle: SyncState = { connection: 'unknown', syncing: false, waiting: 0, conflicts: 0, problems: 0, error: null };

export interface Account {
  session: Session;
  store: Store;
  api: ReturnType<typeof client>;
}

interface App {
  /** undefined while the saved session is being read. */
  account: Account | null | undefined;
  status: SyncState;
  syncNow: () => Promise<void>;
  signIn: (server: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Context = React.createContext<App | null>(null);

/** One database per person and server: signing in as someone else never shows or sends another's records. */
const databaseName = (session: Session) => `sitecheck-${session.userId}-${session.server.replace(/\W+/g, '_')}.db`;

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = React.useState<Account | null>();
  const [status, setStatus] = React.useState<SyncState>(idle);

  const open = React.useCallback(async (session: Session) => {
    const store = new Store(await openDb(databaseName(session)));
    await store.init();
    setStatus(idle);
    setAccount({ session, store, api: client(platform, session) });
  }, []);

  React.useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((saved) => (saved ? open(JSON.parse(saved) as Session) : setAccount(null)))
      .catch(() => setAccount(null));
  }, [open]);

  const signIn = React.useCallback(
    async (server: string, email: string, password: string) => {
      const session = await requestSession(platform, server, email, password);
      await SecureStore.setItemAsync(KEY, JSON.stringify(session));
      await open(session);
    },
    [open],
  );

  const signOut = React.useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY);
    setAccount(null);
  }, []);

  const run = React.useMemo(() => account && syncer(account.store, account.api), [account]);
  const busy = React.useRef(false);
  const editedWhileBusy = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  const refresh = React.useCallback(async () => {
    if (!account) return;
    const [waiting, conflicts, problems] = await Promise.all([
      account.store.waiting(), account.store.conflicts(), account.store.problems(),
    ]);
    setStatus((s) => ({ ...s, waiting, conflicts: conflicts.length, problems: problems.length }));
  }, [account]);

  const syncNow = React.useCallback(async () => {
    if (!run || !account || busy.current) return;
    busy.current = true;
    editedWhileBusy.current = false;
    setStatus((s) => ({ ...s, syncing: true }));
    try {
      const report = await run();
      setStatus((s) => ({ ...s, connection: 'online', error: null }));
      // Something was edited while sending: go again, unless this run moved nothing (which would only repeat).
      if (editedWhileBusy.current && report.sent + report.photos > 0 && (await account.store.waiting())) {
        timer.current = setTimeout(syncNow, 500);
      }
    } catch (error) {
      if (error instanceof SignedOut) await signOut();
      else if (error instanceof Unavailable) setStatus((s) => ({ ...s, connection: 'offline', error: null }));
      else setStatus((s) => ({ ...s, error: (error as Error).message }));
    } finally {
      busy.current = false;
      setStatus((s) => ({ ...s, syncing: false }));
      await refresh();
    }
  }, [run, account, refresh, signOut]);

  React.useEffect(() => {
    if (!account) return;
    const unsubscribe = account.store.subscribe(() => {
      void refresh();
      if (busy.current) {
        editedWhileBusy.current = true;
        return;
      }
      clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        if (await account.store.waiting()) void syncNow();
      }, 1500);
    });
    const every = setInterval(syncNow, 20_000);
    const lifecycle = Lifecycle.addEventListener('change', (state) => state === 'active' && void syncNow());
    void refresh();
    void syncNow();
    return () => {
      unsubscribe();
      clearInterval(every);
      clearTimeout(timer.current);
      lifecycle.remove();
    };
  }, [account, refresh, syncNow]);

  return <Context.Provider value={{ account, status, syncNow, signIn, signOut }}>{children}</Context.Provider>;
}

export function useApp(): App {
  const app = React.useContext(Context);
  if (!app) throw new Error('useApp needs AppProvider above it');
  return app;
}

/** For screens that only exist while signed in. */
export function useAccount(): Account {
  const { account } = useApp();
  if (!account) throw new Error('This screen needs a signed-in account');
  return account;
}

/** Runs a query and runs it again whenever the phone's data changes. */
export function useData<T>(load: (store: Store) => Promise<T>, deps: React.DependencyList = []): T | undefined {
  const { store } = useAccount();
  const [data, setData] = React.useState<T>();
  React.useEffect(() => {
    let latest = 0;
    let gone = false;
    const reload = () => {
      const ticket = ++latest;
      void load(store).then((result) => {
        if (!gone && ticket === latest) setData(() => result);
      });
    };
    reload();
    const unsubscribe = store.subscribe(reload);
    return () => {
      gone = true;
      unsubscribe();
    };
  }, [store, ...deps]);
  return data;
}
