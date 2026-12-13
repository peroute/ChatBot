# Orbit: one place for everyone's work, fed by Claude

## The problem

Work happens in Claude. A project grows, the thread loses context, a new thread starts, a few days pass, and nobody
knows where they left off: what was decided, what is pending, what to do next. Multiply that by several projects
per person and several people per team, and the only way to know what others are doing is to ask them.

## What Orbit is

A section of KB Curation that keeps a live map of work: people, projects and the issues in them, with where each
one was left off and what to do next. It fills itself from Claude: Claude Code sessions sync on their own, and
claude.ai / Claude Desktop chats reach it through a connector. Claude can also read it back, so a new thread can
start from where the last one stopped.

Principles:
- **No work log to type.** What you did in Claude is the log. Typing is optional (in the app or in Claude).
- **Everything is traceable.** Every change says where it came from (which session, which chat, who) and can be undone.
- **Only what's shared.** You see your own work and what others share with you; nothing else.
- **Claude in and out.** Claude writes to Orbit (tools, hooks, import) and reads from it (tools, memory export).

## Concepts

Orbit and Worklog (planning/worklog.md) share one model of work. Worklog manages it like Jira; Orbit is the god's-eye view
and the way in and out for Claude.

| Thing | What it is |
|---|---|
| Person | A KB Curation user with Personal KB on. |
| Project | A piece of work with a key (KBC). Its members see it, nobody else ("only what's shared"). Orbit adds an AI-kept summary, "where I left off" and next steps. |
| Issue | KBC-12: epic, story, task, bug, subtask (or idea, question, decision). To Do → In Progress → In Review → Done, or Blocked / Won't Do. |
| Update | One entry on a project's timeline: progress, a decision, a blocker, a hand-off. |
| Session | A Claude conversation that came in: a Claude Code session, an imported claude.ai chat, or a log through the connector or the app. |
| Change | Every change from any screen, chat or session, with what was there before: issue history, audit trail, undo. |

## Screens

1. **Overview (the god's eye).** A live graph: you, the people in your projects, the projects and their issues,
   coloured by status, sized by activity. Beside it: *Pick up where you left off* (your last touched projects with
   their left-off note), *Start here* (blocked, overdue, in review, stale, urgent, what unblocks others), *Waiting on
   others*, and the latest activity.
2. **Project (Orbit lens).** Summary, where I left off, next steps, timeline, linked Claude sessions; the issues
   themselves open in Worklog.
3. **People.** For each person in your projects: what they have in progress, in review or blocked.
4. **Chat.** Ask anything, or tell it what you did, or "create a task for Ryan". Pick the context (all, some projects,
   a person). It reads and acts with the same tools Claude gets; every change is shown and can be undone.
5. **Inbox.** What came in from Claude and what Orbit did with it, with undo. Sessions from folders that are not
   turned on wait here until you pick them.
6. **Connect Claude.** The connector address, access tokens, the Claude Code sync (one command), the folders it
   syncs, importing a claude.ai export, and exporting Orbit as memory for Claude.

## How Claude connects

| Way | Works in | How |
|---|---|---|
| Connector (MCP) | claude.ai, Claude Desktop, Claude Code | A remote MCP server at `/kb-curation-api/mcp`. claude.ai and Desktop add it as a custom connector and sign in (OAuth); Claude Code adds it with a token. Tools: my work, overview, where I left off, project, issue, find issues, search, sprint, suggest next, team, memory, log work, create/update issue, comment, log time, create project, add member, set left off, sprints. |
| Claude Code sync | Claude Code | A small hook script. When a session ends (or is compacted), it sends the conversation text (no tool output, no file contents) for folders you turned on. Folders that are not on only send their name, so you can pick them in Connect Claude. When a session starts in a synced folder, it hands Claude "where you left off" for that project. |
| Import | claude.ai | Upload the export from Settings → Privacy → Export data, pick the chats, and Orbit reads them in. |
| Memory out | all | "Export to Claude": a Markdown brief of your work (or one project) to paste into a Claude project's instructions or memory, or a CLAUDE.md. The connector's memory tool gives the same to Claude directly. |

## How things come in

Each session, log or chat message goes through one pipeline: the AI reads it with the person's projects and open
issues, and returns structured changes (which project, new issues and who they are for, status
changes, comments, timeline updates, the new left-off note and next steps). The code applies them, records each as a Change with its source,
and the graph moves. It never touches an issue it was not shown.

## Privacy and security

- Personal access tokens (hashed, named, revocable, last used shown); OAuth 2.1 with PKCE for claude.ai/Desktop.
- Only folders you turn on send conversation text; tool output and file contents never leave the machine.
- Session text is kept for search and can be deleted; the extracted work stays.
- A project is visible only to its members; its lead and admins control membership.

## Phases

- **v1 (now):** everything above.
- **Next:** a daily digest (email or Teams), GitHub links on issues, notifications when something in your projects
  is blocked or done, team-level views for managers, per-team spaces.
