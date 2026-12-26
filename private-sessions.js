/*
  PRIVATE TRAINING — WEEKLY SCHEDULE
  ----------------------------------
  Edit this file each week. The Private Training section on the site is built from it.

  Each session:
    time:   "4pm"
    level:  "yellow" | "red" | "black" | "all"   (training groups; elementary/middle/high still work)
    label:  optional — replaces the level name (e.g. "HS juniors & seniors")
    spots:  number of spots left (e.g. 2). Leave out if just "open".
    booked: true when full. Add  waitlist: true  to offer a waitlist.
    price:  optional — "$30"
    tag:    optional — short badge, e.g. "Ending soon"
    location: optional — only when this session is somewhere other than the day's location (e.g. "SAC")
    about:  optional — longer description (shows under the session)

  Day:
    day, location ("" for a day off), note (optional), sessions: [ ... ]
    Days that have passed come off the site by themselves. When the whole week has passed, the site
    shows "Ask for this week's times" until weekStart is changed.
    A day off: sessions: [] with a note, e.g. "No sessions this Saturday."
*/
window.PRIVATE_SESSIONS = {
  weekStart: "2026-12-28", // the Monday of this schedule's week (YYYY-MM-DD). Each day shows its date, e.g. "Monday 11/23". Change this every week.
  weekOf: "", // optional label override, e.g. "Nov 23 – 29". Leave "" to build it from weekStart.
  email: "pellsgkschool@gmail.com",
  phone: "+19083387026",          // used by the Text Laurie button
  phoneDisplay: "(908) 338-7026",

  days: [
    {
      day: "Monday",
      location: "",
      note: "No group sessions. Winter Break Camp is 9am–4pm at Sports World.",
      sessions: [],
    },
    {
      day: "Tuesday",
      location: "Location TBD",
      sessions: [
        { time: "11am", level: "black", spots: 4 },
        { time: "12pm", level: "all" },
      ],
    },
    {
      day: "Wednesday",
      location: "Location TBD",
      note: "Winter Boot Camp kicks off, 2–5pm. Ask Laurie about the waitlist.",
      sessions: [
        { time: "9am", level: "all" },
        { time: "10am", level: "all" },
        { time: "11am", level: "all" },
      ],
    },
    {
      day: "Thursday",
      location: "Location TBD",
      sessions: [
        { time: "9am", level: "all" },
        { time: "10am", level: "all" },
        { time: "11am", level: "all" },
      ],
    },
    {
      day: "Friday",
      location: "Location TBD",
      sessions: [
        { time: "9am", level: "all" },
        { time: "10am", level: "all" },
        { time: "11am", level: "all" },
      ],
    },
    {
      day: "Saturday",
      location: "Location TBD",
      sessions: [
        { time: "8am", level: "all" },
        { time: "9am", level: "all" },
        { time: "10am", level: "black", label: "College group" },
        { time: "11am", level: "all" },
      ],
    },
    {
      day: "Sunday",
      location: "Location TBD",
      note: "Space available in Boot Camp, 8th grade to college.",
      sessions: [
        { time: "8am", level: "all" },
        { time: "9am", level: "all" },
        { time: "10am", level: "black", label: "College group" },
        { time: "11am", level: "all" },
      ],
    },
  ],
};
