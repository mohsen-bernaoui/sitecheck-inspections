/** Checklists a new inspection can start from. Each item is the condition that should be true. */
export const templates = [
  {
    id: 'fire',
    name: 'Fire safety',
    items: [
      'Exits are clear',
      'Extinguishers are in date',
      'Smoke detectors respond',
      'Emergency lights work',
      'Assembly point is signed',
    ],
  },
  {
    id: 'electrical',
    name: 'Electrical',
    items: ['No exposed wiring', 'Sockets are not overloaded', 'Panels are closed and labelled', 'No cables across walkways'],
  },
  {
    id: 'walk',
    name: 'Walk-through',
    items: ['Walkways are clear', 'Handrails are fixed', 'Chemicals are labelled', 'First aid kit is stocked'],
  },
  { id: 'blank', name: 'Blank', items: [] },
] as const;
