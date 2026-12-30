// The tools Claude sees: names, descriptions and the shape of their arguments.
import { PROJECT_STATUS, STATUS } from '../../public/core.js';

const S = (description, extra) => ({ type: 'string', description, ...extra });

const N = description => ({ type: 'number', description });

const L = (items, description) => ({ type: 'array', items, description });

const st = STATUS.map(x => x[0]);

const pst = PROJECT_STATUS.map(x => x[0]);

const taskFields = {
  title: S('Short title'),
  project: S('Project name or key'),
  status: S('Workflow state', { enum: st }),
  priority: {
    type: 'integer',
    enum: [0, 1, 2, 3, 4],
    description: '1 urgent, 2 high, 3 medium, 4 low, 0 none',
  },
  due: S(
    'Date, needed only for a time, reminder or repeat: YYYY-MM-DD, or "YYYY-MM-DD HH:MM" to get a reminder then. It is always the same day as the deadline, so setting it moves the deadline too. Empty string clears it and keeps the deadline',
  ),
  repeat: S(
    'Like "every week", "every mon, thu", "every 15th", "every! 3 days" (counted from completion). Empty string clears it',
  ),
  labels: L({ type: 'string' }),
  notes: S('Markdown description'),
  parent: S('Parent task ID such as HOME-12, for subtasks'),
  section: S('Group inside the project'),
  deadline: S(
    'YYYY-MM-DD: the main date of a task. It decides what shows under Today and Upcoming. Empty string clears the date too',
  ),
  remind_before: N('Minutes before the due time to remind'),
};

const eventFields = {
  title: S('Title'),
  start: S('"YYYY-MM-DD HH:MM" in the hub time zone, or YYYY-MM-DD for all-day'),
  end: S('Same format as start. For all-day events, the last day included. Default: one hour, or one day'),
  location: S('Place'),
  notes: S('Description'),
  calendar: S('Calendar name, only when creating and more than one is connected'),
  repeat: S('Only when creating, like "every week"'),
};

const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

export const TOOLS = [
  [
    'get_overview',
    "Start here. Today's date and time zone, initiatives with their projects, connected calendars, and what is overdue or due today.",
    obj({}),
    'read',
  ],
  [
    'search',
    'Find tasks (open and completed), pages, projects, comments and events by text.',
    obj({ query: S('Words to look for') }, ['query']),
    'read',
  ],
  [
    'list_tasks',
    'List tasks, soonest due first. Filters combine. Undated items of knowledge projects appear only when you name the project.',
    obj({
      project: S('Project name or key'),
      initiative: S('Initiative name'),
      status: S('Default: all open tasks', { enum: [...st, 'open', 'all'] }),
      label: S('Label'),
      due_by: S('YYYY-MM-DD: due on or before'),
      limit: N('Default 50, at most 200'),
    }),
    'read',
  ],
  [
    'get_task',
    'One task with notes, subtasks and comments.',
    obj({ id: S('Task ID such as HOME-12') }, ['id']),
    'read',
  ],
  [
    'create_tasks',
    'Create one or more tasks. Without a project they go to the Inbox.',
    obj({ tasks: L(obj(taskFields, ['title'])) }, ['tasks']),
    'add',
  ],
  [
    'update_tasks',
    'Change fields of existing tasks. Fields you leave out stay as they are. To finish tasks use complete_tasks, so repeating ones move to their next date.',
    obj({ tasks: L(obj({ id: S('Task ID such as HOME-12'), ...taskFields }, ['id'])) }, ['tasks']),
    'edit',
  ],
  [
    'skip_tasks',
    'Skip the current occurrence of repeating tasks: they move to their next date without being marked done.',
    obj({ ids: L({ type: 'string' }) }, ['ids']),
    'edit',
  ],
  [
    'complete_tasks',
    'Mark tasks done. Repeating tasks move to their next date.',
    obj({ ids: L({ type: 'string' }) }, ['ids']),
    'edit',
  ],
  [
    'delete_tasks',
    'Delete tasks and their subtasks. The reply says how to undo. Only when the user asks to delete.',
    obj({ ids: L({ type: 'string' }) }, ['ids']),
    'delete',
  ],
  [
    'restore',
    'Undo a deletion, using the token a delete tool returned.',
    obj({ token: S('Token from the delete reply') }, ['token']),
    'edit',
  ],
  [
    'add_comment',
    'Add a comment to a task.',
    obj({ id: S('Task ID'), text: S('Comment, Markdown') }, ['id', 'text']),
    'add',
  ],
  [
    'add_file',
    "Add an image or PDF, kept in the owner's Google Drive. With a task, it goes at the end of the task's notes. Without one, put the returned Markdown in a page with save_page.",
    obj(
      {
        name: S('File name, such as bag.jpg'),
        content: S(
          'The file as base64 text: PNG, JPEG, GIF, WebP or PDF, up to 5 MB. Make large photos smaller first',
        ),
        task: S('Task ID such as HOME-12'),
      },
      ['name', 'content'],
    ),
    'add',
  ],
  [
    'save_project',
    'Create a project, or change one when id is given.',
    obj({
      id: S('Existing project name or key; leave out to create'),
      name: S('Name'),
      key: S('2 to 6 letters used in task IDs'),
      initiative: S('Initiative name; empty string removes it'),
      summary: S('What it is about, Markdown'),
      status: S('State', { enum: pst }),
      target_date: S('YYYY-MM-DD'),
      kind: S('tasks: work to do. knowledge: notes and reference, kept out of task lists', {
        enum: ['tasks', 'knowledge'],
      }),
    }),
    'edit',
  ],
  [
    'save_initiative',
    'Create an initiative (a goal that groups projects), or change one when id is given.',
    obj({
      id: S('Existing initiative name; leave out to create'),
      name: S('Name'),
      summary: S('What it is about, Markdown'),
      status: S('State', { enum: pst }),
      target_date: S('YYYY-MM-DD'),
      project_order: L(
        { type: 'string' },
        'Its projects by name or key, in the order to show them. Projects left out come after these',
      ),
    }),
    'edit',
  ],
  [
    'delete_project',
    'Delete a project and its tasks. The reply says how to undo. Only when the user asks to delete; prefer status "archived".',
    obj({ id: S('Project name or key') }, ['id']),
    'delete',
  ],
  [
    'delete_initiative',
    'Delete an initiative. Its projects stay. Only when the user asks to delete.',
    obj({ id: S('Initiative name') }, ['id']),
    'delete',
  ],
  [
    'list_pages',
    'Pages (trips, people, notes) without their text. A page belongs to an initiative or to one of its projects; subpages follow their parent. Filters combine.',
    obj({
      initiative: S('Initiative name: its own pages and those of its projects'),
      project: S('Project name or key'),
      unplaced: { type: 'boolean', description: 'Only pages that are in no initiative or project yet' },
      theme: S('Theme name'),
      tag: S('Tag'),
      parent: S('Page id or title: only its subpages'),
    }),
    'read',
  ],
  [
    'get_page',
    'One page with its full Markdown text, fields, subpages, the pages that link to it, and the link that opens it in the app.',
    obj({ id: S('Page id or exact title') }, ['id']),
    'read',
  ],
  [
    'save_page',
    'Create a page, or change one when id is given. Text is Markdown; link other pages with [[Title]]. To change text, prefer append, or replace with find and replace_with; body replaces everything (earlier versions are kept).',
    obj({
      id: S('Existing page id or title; leave out to create'),
      title: S('Title'),
      body: S('Whole text in Markdown'),
      append: S('Markdown to add at the end'),
      find: S('Exact text to replace; must occur once'),
      replace_with: S('New text for find'),
      theme: S('Theme name; made if it does not exist'),
      parent: S('Parent page id or title; empty string removes it'),
      initiative: S('Put the page directly in this initiative'),
      project: S('Put the page in this project instead; empty string removes it'),
      tags: L({ type: 'string' }),
      fields: {
        type: 'object',
        description:
          'Named fields such as {"Status":"Planning","Dates":"3 to 9 May"}. Merged with existing ones; empty string removes a field',
        additionalProperties: { type: 'string' },
      },
      pinned: { type: 'boolean' },
    }),
    'edit',
  ],
  [
    'turn_into_pages',
    'Move notes that were stored as tasks into pages, word for word: title, notes, simple subtasks and comments. The tasks are then deleted (undo tokens returned). Items with a due date are refused, since they would lose it.',
    obj(
      {
        ids: L({ type: 'string' }, 'Task IDs, at most 4'),
        initiative: S('Put the pages directly in this initiative'),
        project: S('Or in this project'),
        parent: S('Or inside this page'),
      },
      ['ids'],
    ),
    'edit',
  ],
  [
    'delete_page',
    'Delete a page and its subpages. The reply says how to undo. Only when the user asks to delete.',
    obj({ id: S('Page id or exact title') }, ['id']),
    'delete',
  ],
  [
    'list_events',
    'Calendar events between two dates, included.',
    obj({ from: S('YYYY-MM-DD, default today'), to: S('YYYY-MM-DD, default 7 days after') }),
    'read',
  ],
  [
    'save_event',
    'Create a calendar event, or change one when id is given. It syncs to Google Calendar. Guests can only be invited in Google Calendar.',
    obj({
      id: S('Event id from list_events; leave out to create'),
      whole_series: { type: 'boolean', description: 'For a repeating event: change every occurrence' },
      ...eventFields,
    }),
    'edit',
  ],
  [
    'delete_event',
    'Delete a calendar event, in Google Calendar too. Only when the user asks to delete.',
    obj(
      {
        id: S('Event id from list_events'),
        whole_series: { type: 'boolean', description: 'Delete every occurrence' },
      },
      ['id'],
    ),
    'delete',
  ],
].map(([name, description, inputSchema, kind]) => ({
  name,
  description,
  inputSchema,
  annotations: {
    readOnlyHint: kind === 'read',
    destructiveHint: kind === 'delete',
    idempotentHint: kind === 'read',
    openWorldHint: false,
  },
}));
