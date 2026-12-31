import { expect, it } from "vitest";
import { findTools, trimmed } from "../src/tool-search.ts";

const tool = (name: string, description: string, ...properties: string[]) => ({
  name,
  description,
  inputSchema: { type: "object", properties: Object.fromEntries(properties.map((p) => [p, {}])) },
});
const TOOLS = [
  tool("clickup_create_task", "Creates a task in a list.", "list_id", "name", "due_date"),
  tool("clickup_update_task", "Changes the fields of a task.", "task_id", "status", "name"),
  tool("clickup_delete_task", "Permanently deletes a task.", "task_id"),
  tool("clickup_get_task", "Returns one task with its details.", "task_id"),
  tool("clickup_filter_tasks", "Returns tasks that match filters.", "assignees", "due_date_lt"),
  tool("clickup_create_folder", "Creates a folder in a space.", "space_id", "name"),
  tool("clickup_create_list", "Creates a list in a space.", "space_id", "name"),
  tool("clickup_create_task_comment", "Adds a comment to a task.", "task_id", "comment_text"),
  tool("clickup_get_workspace_members", "Lists everybody in the workspace.", "workspace_id"),
  tool("clickup_start_time_tracking", "Starts a timer for a task.", "task_id"),
  tool("clickup_get_time_entries", "Returns tracked time in a period.", "start_date", "end_date"),
  tool("clickup_attach_task_file", "Uploads a file to a task.", "task_id", "file_url"),
  tool("notion_createPage", "Creates a page in a database or below a page.", "parent", "title"),
  tool("notion_search", "Searches pages and databases by title.", "query"),
  tool("notion_archivePage", "Moves a page to the trash.", "page_id"),
  tool("notion_appendBlocks", "Adds text to the end of a page.", "page_id", "children"),
  tool("gmail_send_message", "Sends an email.", "to", "subject", "body"),
  tool("gmail_create_draft", "Saves an email without sending it.", "to", "subject", "body"),
  tool("gmail_search_threads", "Finds conversations with Gmail's search words.", "query"),
  tool("gmail_trash_message", "Puts an email in the trash.", "message_id"),
  tool("gmail_modify_labels", "Adds or removes labels of a message.", "message_id", "labels"),
  tool("gcal_create_event", "Creates an event in a calendar.", "start", "end", "attendees"),
  tool("gcal_list_events", "Lists events between two times.", "time_min", "time_max"),
  tool("gcal_delete_event", "Deletes an event.", "event_id"),
  tool("gcal_patch_event", "Changes the time or the guests of an event.", "event_id", "start"),
  tool("stripe_list_invoices", "Lists the invoices of a customer.", "customer", "status"),
  tool("stripe_create_refund", "Gives money back for a charge.", "charge", "amount"),
  tool("stripe_list_charges", "Lists charges.", "customer", "limit"),
  tool("slack_post_message", "Posts a message to a channel.", "channel", "text"),
  tool("slack_list_channels", "Lists the channels of a workspace.", "limit"),
  tool("drive_upload_file", "Stores a file in Drive.", "name", "content"),
  tool("drive_share_file", "Gives somebody access to a file.", "file_id", "email", "role"),
  tool("drive_export_file", "Returns a file as PDF or text.", "file_id", "mime_type"),
  tool("github_create_issue", "Opens an issue in a repository.", "owner", "repo", "title"),
  tool("github_merge_pull_request", "Merges a pull request.", "owner", "repo", "number"),
  ...Array.from({ length: 30 }, (_, at) => tool(`crm_report_${at}`, `Runs report ${at}.`, "year")),
];

it.each([
  ["make a task", "clickup_create_task"],
  ["add a new todo in clickup", "clickup_create_task"],
  ["remove a task", "clickup_delete_task"],
  ["mark a task as done, change its status", "clickup_update_task"],
  ["find tasks by assignee", "clickup_filter_tasks"],
  ["make a new folder", "clickup_create_folder"],
  ["leave a remark on a ticket", "clickup_create_task_comment"],
  ["who is in the workspace", "clickup_get_workspace_members"],
  ["start a timer", "clickup_start_time_tracking"],
  ["attach a file to a task", "clickup_attach_task_file"],
  ["write a notion doc", "notion_createPage"],
  ["look for a page in notion", "notion_search"],
  ["delete a notion page", "notion_archivePage"],
  ["send mail to somebody", "gmail_send_message"],
  ["compose an email draft", "gmail_create_draft"],
  ["look up mails in gmail", "gmail_search_threads"],
  ["tag an email", "gmail_modify_labels"],
  ["schedule a meeting", "gcal_create_event"],
  ["show my appointments", "gcal_list_events"],
  ["cancel a meeting", "gcal_delete_event"],
  ["reschedule an event", "gcal_patch_event"],
  ["customer bills", "stripe_list_invoices"],
  ["refund a payment", "stripe_create_refund"],
  ["write to a slack channel", "slack_post_message"],
  ["open a github ticket", "github_create_issue"],
])("%s → %s", (query, wanted) => {
  const found = findTools(TOOLS, query).map(({ name }) => name);
  expect(found.slice(0, 3)).toContain(wanted);
  expect(found.length).toBeLessThanOrEqual(5);
});

it("prefers what worked before, but brings in nothing that does not fit", () => {
  const [a, b] = [tool("a_get_note", "Note."), tool("b_get_note", "Note.")];
  expect(findTools([a, b], "note")[0]?.name).toBe("a_get_note");
  expect(findTools([a, { ...b, used: 9 }], "note")[0]?.name).toBe("b_get_note");
  expect(findTools([a, { ...b, used: 900 }], "zebra")).toEqual([]);
  expect(findTools([], "note")).toEqual([]);
  expect(findTools([a], "the of a")).toEqual([]);
});

it("shortens a schema without losing an argument that is called like a keyword", () => {
  const schema = {
    $schema: "x",
    title: "Input",
    type: "object",
    properties: {
      title: { type: "string", title: "Title", description: "d".repeat(500), examples: ["a"] },
      examples: { enum: ["title"] },
    },
    required: ["title"],
  };
  const short = trimmed(schema) as typeof schema;
  expect(Object.keys(short)).toEqual(["type", "properties", "required"]);
  expect(Object.keys(short.properties)).toEqual(["title", "examples"]);
  expect(Object.keys(short.properties.title)).toEqual(["type", "description"]);
  expect(short.properties.title.description.length).toBeLessThan(170);
  expect(short.properties.examples).toEqual({ enum: ["title"] });
});
