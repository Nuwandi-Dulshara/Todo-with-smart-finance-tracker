
# Implement Advanced Task Management Features

Implement the following features within the existing Task Management module.

Maintain the existing application theme, UI design, font sizes, sidebar, routing system, and backend architecture.

# 1. Kanban Board

Location: `frontend/src/pages/Task-management/kanban-board/`

## 1.1. Index Page

- Page title: **Kanban Board**
- Add Task button.
- Search bar to search tasks by name.
- Filter by:
  - Category
  - Priority
  - Status
  - Due Date
- Clear Filters button.

## 1.2. Kanban Columns

Display tasks under the following columns using the existing task statuses:

- To Do
- In Progress
- On Hold
- Completed

Each column should display:

- Column name.
- Total task count.
- Add Task button.
- Empty-state message when no tasks exist.

## 1.3. Task Cards

Each task card should display:

- Task ID.
- Task Name.
- Category.
- Priority.
- Start Date.
- Due Date.
- Subtask completion progress.
- Overdue indicator.
- Actions menu:
  - View
  - Edit
  - Duplicate
  - Delete

## 1.4. Drag-and-Drop Functionality

- Allow users to drag tasks between columns.
- Allow users to reorder tasks within the same column.
- Automatically update the task status when moved to another column.
- Save task status and position changes in the database.
- Display success or error notifications.
- Restore the previous task position if the backend update fails.

## 1.5. Implementation Requirements

- Create separate components:
  - `KanbanBoard.tsx`
  - `KanbanColumn.tsx`
  - `KanbanTaskCard.tsx`
- Connect with the existing task management API.
- Synchronize changes with the My Tasks page.
- Ensure drag-and-drop functionality works correctly.
- Maintain a responsive layout with horizontal scrolling when required.


# 2. Today and Upcoming

Location: `frontend/src/pages/Task-management/today-upcoming/`

## 2.1. Index Page

- Page title: **Today and Upcoming**
- Add Task button.
- Search bar to search tasks by name.
- Filter by:
  - Category
  - Priority
  - Status
  - Date Range
- Clear Filters button.

## 2.2. Summary Cards

Display the following summary cards:

- Today's Tasks
- Upcoming Tasks
- Overdue Tasks
- Completed Today

Calculate all summary values using actual database records.

## 2.3. Task Sections

Display tasks under the following sections:

### Overdue Tasks

- Display incomplete tasks with expired due dates.
- Highlight overdue tasks using an appropriate indicator.

### Today

- Display tasks due today.
- Display tasks scheduled to start today.

### Tomorrow

- Display tasks scheduled to start or become due tomorrow.

### Next 7 Days

- Display upcoming tasks within the next seven days.
- Exclude tasks already displayed under Today and Tomorrow.

### Later

- Display future tasks beyond the next seven days.

## 2.4. Task Table

Display the following columns:

- ID
- Task Name
- Category
- Priority
- Status
- Start Date
- Due Date
- Due Time
- Actions

Actions:

- View
- Edit
- Mark as Completed
- Reschedule
- Delete

## 2.5. Reschedule Modal

- Display the selected task name.
- Start Date field.
- Due Date field.
- Due Time field.
- Save Changes button.
- Cancel button.
- Validate all date and time values.

## 2.6. Implementation Requirements

- Create separate components:
  - `TodayUpcoming.tsx`
  - `ScheduledTaskTable.tsx`
  - `RescheduleTaskModal.tsx`
- Automatically group tasks according to their scheduled dates.
- Avoid displaying the same task in multiple date sections.
- Exclude completed, archived, and deleted tasks from active task sections.
- Use the user's configured timezone.
- Include empty-state messages and pagination where required.
- Synchronize changes with all related task pages.


# 3. Recurring Tasks

Location: `frontend/src/pages/Task-management/recurring-tasks/`

## 3.1. Index Page

- Page title: **Recurring Tasks**
- Add Recurring Task button.
- Search bar to search recurring tasks by name.
- Filter by:
  - Category
  - Priority
  - Recurrence Type
  - Status
  - Next Occurrence Date

Display all recurring tasks in a table with the following columns:

- ID
- Task Name
- Category
- Priority
- Recurrence Type
- Next Occurrence
- End Date
- Status
- Actions

Actions:

- View
- Edit
- Pause
- Resume
- Delete

Include pagination and an empty-state message.

## 3.2. Create Page

- Page title: **Add Recurring Task**

Form fields:

- Task Name (required).
- Description (optional).
- Category.
- Priority.
- Start Date.
- Due Time (optional).
- Recurrence Type:
  - Daily
  - Weekly
  - Monthly
  - Yearly
  - Custom
- Repeat Every:
  - Number of days, weeks, months, or years.
- Repeat On:
  - Select days of the week for weekly recurrence.
  - Select a day of the month for monthly recurrence.
- End Recurrence:
  - Never
  - On a specific date
  - After a specified number of occurrences
- Add Subtasks (optional).
- Add Notes (optional).

Buttons:

- Save Recurring Task
- Cancel

Display a recurrence schedule preview before saving.

## 3.3. Update Page

- Page title: **Update Recurring Task**
- Automatically populate existing recurring task details.
- Allow users to update recurrence settings and task information.
- Display the next occurrence based on updated settings.

Buttons:

- Update Recurring Task
- Cancel

Allow users to choose whether changes apply to:

- The selected occurrence only.
- The selected occurrence and future occurrences.

Preserve previously completed occurrences.

## 3.4. Pause and Resume

- Allow users to pause recurring tasks.
- Prevent new occurrences from being generated while paused.
- Allow users to resume recurring tasks.
- Recalculate the next occurrence when resumed.
- Do not generate duplicate or missed occurrences automatically after resuming.

## 3.5. Delete Confirmation

Use SweetAlert2 for the confirmation modal.

- Allow users to delete a selected occurrence.
- Allow users to stop the recurrence and remove future uncompleted occurrences.
- Preserve previously completed occurrences.
- Display success or error notifications.

## 3.6. Implementation Requirements

- Create separate components:
  - `RecurringTasks.tsx`
  - `CreateRecurringTask.tsx`
  - `UpdateRecurringTask.tsx`
  - `ViewRecurringTask.tsx`
  - `RecurrenceSettings.tsx`
- Implement a backend recurrence scheduling system.
- Generate recurring task occurrences automatically.
- Display generated tasks in My Tasks, Kanban Board, and Today and Upcoming.
- Prevent duplicate task generation using database constraints.
- Store recurrence rules and generated task relationships.
- Handle monthly dates, leap years, and timezone differences correctly.
- Ensure recurrence generation continues when the frontend is closed.
- Implement complete frontend and backend validation.


# 4. Time Tracking

Location: `frontend/src/pages/Task-management/time-tracking/`

## 4.1. Index Page

- Page title: **Time Tracking**
- Start Timer button.
- Add Time Entry button.
- Search bar to search entries by task name.
- Filter by:
  - Task
  - Category
  - Date Range
  - Entry Type
- Clear Filters button.

## 4.2. Summary Cards

Display the following summary cards:

- Time Tracked Today
- Time Tracked This Week
- Time Tracked This Month
- Total Time Tracked

Display durations in hours and minutes.

## 4.3. Active Timer

Display the following information:

- Task Name.
- Category.
- Timer Start Time.
- Current Elapsed Time.
- Pause button.
- Resume button.
- Stop button.

Timer functionality:

- Start tracking time for a selected task.
- Pause and resume the timer.
- Stop the timer and save the recorded session.
- Prevent multiple active timers for the same user.
- Exclude paused duration from tracked time.
- Maintain timer state after page refresh.
- Calculate elapsed time using backend timestamps.
- Allow users to navigate to other pages while tracking time.

## 4.4. Time Entries Table

Display the following columns:

- ID
- Task Name
- Category
- Date
- Start Time
- End Time
- Duration
- Entry Type (Automatic or Manual)
- Description
- Actions

Actions:

- View
- Edit
- Delete

Include pagination and an empty-state message.

## 4.5. Create Manual Time Entry Page

- Page title: **Add Time Entry**

Form fields:

- Select Task (required).
- Date (required).
- Start Time (required).
- End Time (required).
- Duration (automatically calculated).
- Description (optional).

Buttons:

- Save Time Entry
- Cancel

Validate start time, end time, duration, and overlapping time entries.

## 4.6. Update Time Entry Page

- Page title: **Update Time Entry**
- Automatically populate existing entry details.
- Allow users to update the date, start time, end time, and description.
- Automatically recalculate the duration.

Buttons:

- Update Time Entry
- Cancel

## 4.7. Time Tracking Reports

Display the following reports:

- Daily tracked time.
- Weekly tracked time.
- Monthly tracked time.
- Time spent by task.
- Time spent by category.
- Estimated time versus actual time, if task estimates are available.

Use appropriate charts and actual database records.

## 4.8. Delete Confirmation

Use SweetAlert2 for the delete confirmation modal.

- Title: "Are you sure?"
- Message: "Are you sure you want to delete this time entry?"
- Buttons: "Yes, Delete" and "Cancel".
- Automatically update time tracking summaries after deletion.

## 4.9. Implementation Requirements

- Create separate components:
  - `TimeTracking.tsx`
  - `ActiveTimer.tsx`
  - `CreateTimeEntry.tsx`
  - `UpdateTimeEntry.tsx`
  - `ViewTimeEntry.tsx`
  - `TimeTrackingReports.tsx`
- Implement complete backend time tracking operations.
- Store timer sessions and manual entries in the database.
- Automatically calculate task-level total tracked time.
- Prevent negative durations and overlapping time entries.
- Prevent invalid or simultaneous active timer sessions.
- Require users to stop active timers before deleting or archiving linked tasks.
- Preserve historical time records when tasks are archived.


# 5. Achieved Tasks

Location: `frontend/src/pages/Task-management/achieved-tasks/`

This feature manages successfully completed tasks and completed tasks that have been archived.

## 5.1. Index Page

- Page title: **Achieved Tasks**
- Search bar to search tasks by name.
- Filter by:
  - Category
  - Priority
  - Completion Date
  - Archive Status
- Clear Filters button.

## 5.2. Summary Cards

Display the following summary cards:

- Total Achieved Tasks
- Completed Today
- Completed This Week
- Completed This Month

## 5.3. Task Tabs

- All Achieved Tasks
- Completed Tasks
- Archived Tasks

## 5.4. Tasks Table

Display the following columns:

- ID
- Task Name
- Category
- Priority
- Start Date
- Due Date
- Completion Date
- Total Tracked Time
- Archive Status
- Actions

Actions:

- View
- Reopen Task
- Archive
- Unarchive
- Delete

Display actions according to the current task state.

Include pagination and an empty-state message.

## 5.5. View Achieved Task Page

- Page title: **Achieved Task Details**

Display:

- Task ID.
- Task Name.
- Description.
- Category.
- Priority.
- Original Start Date.
- Original Due Date.
- Completion Date.
- Completion Status.
- Completed Subtasks.
- Task Notes.
- Total Tracked Time.
- Task Activity History.

## 5.6. Reopen Task

- Allow users to reopen completed tasks.
- Display a SweetAlert2 confirmation modal.
- Change the task status to To Do.
- Clear the current completion date.
- Remove the archive status when necessary.
- Preserve previous completion information in Task History.
- Display the reopened task in active task pages.

## 5.7. Archive and Unarchive Tasks

- Allow users to archive completed tasks.
- Remove archived tasks from active task views.
- Preserve all task details, subtasks, notes, and time entries.
- Allow users to unarchive tasks.
- Unarchived tasks should remain completed until reopened.

## 5.8. Bulk Actions

- Select multiple completed tasks.
- Select All option.
- Bulk Archive.
- Bulk Reopen.
- Bulk Delete.
- Display confirmation before performing bulk actions.

## 5.9. Implementation Requirements

- Create separate components:
  - `AchievedTasks.tsx`
  - `ViewAchievedTask.tsx`
  - `AchievedTaskSummary.tsx`
- Store task completion timestamps in the database.
- Store archive status and archive timestamps separately.
- Automatically display tasks when their status changes to Completed.
- Do not create duplicate task records when completing or archiving tasks.
- Synchronize changes with My Tasks, Kanban Board, and Today and Upcoming.
- Preserve task history and related records.


# 6. Deleted Tasks

Location: `frontend/src/pages/Task-management/deleted-tasks/`

## 6.1. Index Page

- Page title: **Deleted Tasks**
- Search bar to search deleted tasks by name.
- Filter by:
  - Category
  - Priority
  - Previous Status
  - Deleted Date
- Empty Trash button.
- Clear Filters button.

## 6.2. Deleted Tasks Table

Display the following columns:

- ID
- Task Name
- Category
- Priority
- Previous Status
- Created Date
- Deleted Date
- Actions

Actions:

- View
- Restore
- Permanently Delete

Include pagination and an empty-state message.

## 6.3. View Deleted Task Page

- Page title: **Deleted Task Details**

Display:

- Task ID.
- Task Name.
- Description.
- Category.
- Priority.
- Previous Status.
- Start Date.
- Due Date.
- Subtasks.
- Notes.
- Total Tracked Time.
- Deleted Date.

Display task details in read-only mode.

Buttons:

- Restore Task
- Permanently Delete
- Back

## 6.4. Restore Task

Use SweetAlert2 for the restore confirmation modal.

- Title: "Restore Task?"
- Message: "Are you sure you want to restore this task?"
- Buttons: "Yes, Restore" and "Cancel".
- Restore the task to its previous status.
- Restore related subtasks, notes, and time records.
- Restore its previous archive state when applicable.
- Display a success notification.

## 6.5. Permanently Delete Task

Use SweetAlert2 for the confirmation modal.

- Title: "Permanently Delete Task?"
- Message: "This task will be permanently deleted. This action cannot be undone."
- Buttons: "Yes, Permanently Delete" and "Cancel".
- Permanently remove the task and its exclusively owned dependent records.
- Preserve unrelated or shared financial records.
- Preserve a minimal deletion audit record.
- Display a success notification.

## 6.6. Bulk Actions

- Select multiple deleted tasks.
- Select All option.
- Restore Selected Tasks.
- Permanently Delete Selected Tasks.
- Empty Trash.
- Display a confirmation modal before performing bulk actions.

## 6.7. Empty Trash Confirmation

Use SweetAlert2 for the confirmation modal.

- Title: "Empty Trash?"
- Message: "All deleted tasks will be permanently removed. This action cannot be undone."
- Buttons: "Yes, Empty Trash" and "Cancel".
- Remove only the current user's deleted tasks.

## 6.8. Implementation Requirements

- Create separate components:
  - `DeletedTasks.tsx`
  - `ViewDeletedTask.tsx`
- Implement soft deletion for regular task deletion.
- Store deleted timestamps in the database.
- Preserve related records during soft deletion.
- Exclude deleted tasks from active pages, calendars, and reports.
- Prevent deleted tasks from being edited or tracked.
- Implement secure restore and permanent deletion APIs.
- Use database transactions for permanent deletion and bulk operations.
- Prevent future recurring occurrences from being unintentionally deleted.
- Do not automatically permanently delete tasks without user confirmation.


# 7. Task History

Location: `frontend/src/pages/Task-management/task-history/`

## 7.1. Index Page

- Page title: **Task History**
- Search bar to search history by task name or task ID.
- Filter by:
  - Task
  - Category
  - Activity Type
  - Date Range
- Clear Filters button.

## 7.2. Summary Cards

Display the following summary cards:

- Total Activities
- Activities Today
- Tasks Created
- Tasks Completed
- Tasks Updated

Summary values should respond to the selected filters.

## 7.3. Activity Types

Automatically record the following activities:

- Task Created
- Task Updated
- Task Duplicated
- Task Status Changed
- Task Priority Changed
- Task Category Changed
- Task Rescheduled
- Task Completed
- Task Reopened
- Task Archived
- Task Unarchived
- Task Deleted
- Task Restored
- Task Permanently Deleted
- Subtask Created
- Subtask Updated
- Subtask Completed
- Subtask Deleted
- Note Added
- Note Updated
- Note Deleted
- Recurring Task Created
- Recurring Task Generated
- Recurring Task Updated
- Recurring Task Paused
- Recurring Task Resumed
- Recurring Task Stopped
- Timer Started
- Timer Paused
- Timer Resumed
- Timer Stopped
- Time Entry Added
- Time Entry Updated
- Time Entry Deleted

## 7.4. History Table

Display the following columns:

- ID
- Task ID
- Task Name
- Activity Type
- Description
- Previous Value
- New Value
- Performed By
- Activity Date and Time
- Actions

Actions:

- View Details

Include pagination and an empty-state message.

Display the most recent activities first.

## 7.5. Activity Details Page

- Page title: **Activity Details**

Display:

- Activity ID.
- Task ID.
- Task Name.
- Activity Type.
- Activity Description.
- Changed Fields.
- Previous Values.
- New Values.
- Performed By.
- Activity Date and Time.

Use a clear comparison layout for previous and updated values.

Button:

- Back to Task History

## 7.6. Task Activity Timeline

- Display task activities in chronological order.
- Group activities by date.
- Display activity icons based on activity type.
- Display activity descriptions and timestamps.
- Include the activity timeline within the existing View Task page.

Example activities:

- Task created.
- Priority changed from Medium to High.
- Status changed from To Do to In Progress.
- Due date updated.
- Timer started.
- Task marked as Completed.

## 7.7. Implementation Requirements

- Create separate components:
  - `TaskHistory.tsx`
  - `ViewActivityDetails.tsx`
  - `TaskActivityTimeline.tsx`
  - `TaskHistorySummary.tsx`
- Automatically record task activities through the backend.
- Store previous and new values for relevant changes.
- Store activity timestamps and user ownership.
- Record system-generated activities as System.
- Prevent users from modifying or deleting activity records.
- Preserve minimal task history after permanent task deletion.
- Remove sensitive or deleted task content from retained audit records.
- Do not expose sensitive information in activity logs.
- Use database transactions to keep activity records consistent with task changes.
- Ensure activity history is accurate and does not contain duplicate records.


# 8. Common Implementation Requirements

Apply the following requirements to all seven features.

## 8.1. Frontend Requirements

- Use the existing React and TypeScript architecture.
- Follow the existing folder and component structure.
- Reuse existing buttons, forms, tables, modals, and UI components.
- Maintain the existing application theme and color scheme.
- Maintain consistent and readable font sizes.
- Maintain the existing sidebar, header, and page layout.
- Use SweetAlert2 for confirmation modals and notifications.
- Implement loading states.
- Implement empty states.
- Implement error states.
- Implement search, filtering, sorting, and pagination where applicable.
- Disable submit buttons during API requests.
- Prevent duplicate submissions.
- Display meaningful validation messages.
- Ensure responsive layouts.
- Avoid unnecessary UI elements and animations.
- Connect all pages with the existing routing system.

## 8.2. Backend Requirements

- Use the existing backend framework and architecture.
- Implement all required API endpoints.
- Implement complete database integration.
- Reuse the existing task and category models where possible.
- Create additional models only when required.
- Implement database migrations without losing existing data.
- Implement frontend and backend validation.
- Validate all task, category, recurrence, and time entry relationships.
- Ensure users can only access and manage their own records.
- Validate user ownership for every API operation.
- Implement database transactions where required.
- Implement server-side search, filtering, sorting, and pagination.
- Add appropriate database indexes and constraints.
- Return consistent API responses.
- Handle all exceptions correctly.

## 8.3. ID Requirements

- Use simple auto-incrementing integer IDs for newly created entities.
- Display IDs such as 1, 2, 3, 4, and 5.
- Do not display long UUID values in tables.
- Do not use IDs such as:
  `09ae283c-800b-442a-ac21-258d5652a72e`
- Preserve existing primary keys and relationships.
- If existing entities use UUIDs, add a separate numeric display ID rather than breaking existing relationships.

## 8.4. Data Synchronization

Ensure task information remains consistent across:

- My Tasks
- Task Categories
- Kanban Board
- Today and Upcoming
- Recurring Tasks
- Time Tracking
- Achieved Tasks
- Deleted Tasks
- Task History
- Dashboard
- Calendar

Any task creation, update, completion, status change, archival, deletion, or restoration must be reflected across all relevant pages.

## 8.5. Testing Requirements

Test the following functionalities:

- Task status updates.
- Kanban drag-and-drop.
- Kanban task ordering.
- Today and upcoming task grouping.
- Overdue task identification.
- Recurring task generation.
- Recurrence pause and resume.
- Duplicate recurrence prevention.
- Timer start, pause, resume, and stop.
- Timer persistence after page refresh.
- Manual time entry validation.
- Task completion and reopening.
- Task archiving and unarchiving.
- Task soft deletion.
- Task restoration.
- Permanent deletion.
- Bulk operations.
- Task history generation.
- Search and filtering.
- Pagination.
- User authentication and authorization.
- Cross-user data access prevention.
- Frontend and backend integration.

## 8.6. Final Requirements

- Review the existing codebase before implementation.
- Do not recreate existing functionalities unnecessarily.
- Do not use dummy data.
- Do not use hardcoded statistics.
- Do not create duplicate database models or API endpoints.
- Do not leave incomplete or placeholder functionalities.
- Do not modify unrelated features or pages.
- Do not remove existing working functionalities.
- Fix all errors introduced during implementation.
- Run frontend build and type checks.
- Run backend tests and database migration checks.
- Ensure all seven features work correctly with actual database records.
- Ensure the application runs without frontend, backend, or database errors.
