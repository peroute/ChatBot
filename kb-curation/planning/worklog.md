# Worklog: projects, sprints and tickets, like Jira, connected to everything

## What it is

A section of KB Curation where people track their work and run it as a team: projects, issues (epics, stories, tasks,
bugs, subtasks), a backlog, sprints, a board, comments, time logged and reports. It shares its data with Orbit
(planning/orbit.md), so the same issues show in Orbit's god's-eye view, and Claude can read and change them from anywhere:
"what am I working on?", "create a task for Ryan to check the support site off campus", "move KBC-12 to review",
"log 2 hours on KBC-4".

## Model

| Thing | Like Jira's | Notes |
|---|---|---|
| Project | Project | Key (KBC) and name; a lead; members as viewer, editor or admin; a scrum (sprints) or kanban board. Only members see it. |
| Issue | Issue | KBC-12. Types: epic, story, task, bug, subtask, plus idea, question, decision. Title, description, priority (Lowest … Highest), assignee, reporter, labels, story points, estimate, due date, epic, parent, "blocked by". |
| Workflow | Workflow | To Do → In Progress → In Review → Done; Blocked and Won't Do. The same for every project (custom workflows later). |
| Sprint | Sprint | Future → active (one at a time) → closed. Completing moves unfinished issues to the next sprint or the backlog. |
| Backlog order | Rank | Drag to reorder and to move between sprints and the backlog. |
| Comment, Time | Comment, Work log | Time as "1h 30m", "90m", "1.5h" or "2d" (8-hour days). |
| History | History | Every change, by whom and from where (the app, Orbit chat, Claude Code, claude.ai), with undo. |

Assigning an issue to someone who isn't in the project adds them as an editor, so "create a task for Ryan" just works.

## Screens

1. **Projects**: everything you're in, with open counts and the active sprint; create a project.
2. **Board**: columns by status; drag cards across; filter by assignee, type, label, or "only mine"; swimlanes by assignee.
3. **Backlog**: sprints and the backlog, ranked; drag between them; create, start and complete sprints.
4. **Issue**: the full ticket: edit any field in place, subtasks, epic children, blockers, comments, time, history.
5. **Issues**: the navigator: filter by project, assignee, status, type, label, words or key.
6. **My work**: assigned to me, reported by me, and my time this week.
7. **Timesheet**: my week, by issue and day.
8. **Reports**: burndown of the active sprint, velocity, created vs resolved, workload by person, timeline.
9. **Project settings**: details, board type, members and roles, where it was left off.

## Connected to everything

- **Claude connector (MCP)**, the same one Orbit has: orbit_my_work, orbit_find_issues, orbit_get_issue,
  orbit_create_issue, orbit_update_issue, orbit_comment, orbit_log_time, orbit_sprint, orbit_sprint_admin,
  orbit_create_project, orbit_add_member, and Orbit's tools. Works in claude.ai, Claude Desktop and Claude Code.
- **Orbit chat** inside the app, with the same tools.
- **Claude Code sync and claude.ai import**: sessions are read into issues (new ones, status changes, comments).
- **REST API with personal tokens** for any other tool or script (Authorization: Bearer orb_…).

The public TTU chatbots (K-12, TTU Online, LMS) are for students and families, so they are deliberately not connected.
