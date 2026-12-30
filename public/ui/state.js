// What is on screen, and the preferences of this device.

export const prefs = (() => {
  try {
    return JSON.parse(localStorage.getItem('hub-prefs')) || {};
  } catch {
    return {};
  }
})();

export const keepPrefs = () => {
  try {
    localStorage.setItem('hub-prefs', JSON.stringify(prefs));
  } catch {}
};

/** What the screens share. Data is in store.js; this is only how it is being looked at. */
export const ui = {
  route: 'today', // the part of the address after #
  selected: '', // the task the keyboard is on
  undo: null, // what the Undo button of the message does
  setup: null, // what the server says about connections, for Settings
  busy: '', // a long job that must not be interrupted
  limits: {}, // how many tasks a long list shows, by list
  notion: null, // the Notion import in progress
  calendarError: '',
  journey: { period: 'week', project: '' }, // which road the Journey shows
};
