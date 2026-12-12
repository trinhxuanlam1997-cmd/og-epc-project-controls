-- =============================================================================
-- Column documentation (feeds docs/database/data-dictionary.md via npm run db:docs).
-- Comments only: no structural change.
-- =============================================================================

-- projects
comment on column public.projects.client is 'Client / owner company name.';
comment on column public.projects.location is 'Site / field location.';
comment on column public.projects.contract_type is 'Contract form, e.g. EPC Lump Sum, EPCI, Reimbursable.';
comment on column public.projects.status is 'Lifecycle status of the project.';
comment on column public.projects.start_date is 'Contractual project start (NTP / contract award).';
comment on column public.projects.planned_finish_date is 'Contractual planned completion date.';

comment on column public.project_members.role is 'Role of the user on this project; drives RLS write permissions.';

comment on column public.project_settings.ppi_good_threshold is 'Performance index (SPI/PPI) at or above which status is Good (green).';
comment on column public.project_settings.ppi_warning_threshold is 'Performance index at or above which status is Warning (orange); below it is Critical (red).';

comment on column public.project_calendars.hours_per_day is 'Working hours per working day (converts days ↔ manhours).';
comment on column public.calendar_exceptions.exception_date is 'Date that deviates from the standard work week.';
comment on column public.calendar_exceptions.is_working is 'True = extra working day, false = holiday / non-working day.';

-- reporting periods
comment on column public.reporting_periods.period_type is 'Daily, weekly or monthly reporting period.';
comment on column public.reporting_periods.period_start is 'First day of the period (inclusive).';
comment on column public.reporting_periods.label is 'Display label, e.g. "Week ending 27-Nov-26".';
comment on column public.reporting_periods.status is 'OPEN periods accept updates; CLOSED periods are frozen for reporting.';
comment on column public.reporting_periods.closed_at is 'When the period was closed (required when status = CLOSED).';
comment on column public.reporting_periods.closed_by is 'User who closed the period.';

-- import batches
comment on column public.import_batches.source_type is 'Origin of the data: P6 XER/XML, Excel, manual entry or seed.';
comment on column public.import_batches.target is 'What the import loads: current schedule, baseline, progress, manpower, master data or a register.';
comment on column public.import_batches.file_name is 'Original file name as uploaded.';
comment on column public.import_batches.file_size_bytes is 'Uploaded file size in bytes.';
comment on column public.import_batches.data_date is 'Data date (status date) of the imported schedule / progress.';
comment on column public.import_batches.total_rows is 'Rows read from the source.';
comment on column public.import_batches.valid_rows is 'Rows that passed validation.';
comment on column public.import_batches.error_count is 'Validation errors; a batch with errors can never be COMMITTED.';
comment on column public.import_batches.warning_count is 'Validation warnings (do not block commit).';
comment on column public.import_batches.imported_by is 'User who ran the import.';
comment on column public.import_batches.started_at is 'Import start time.';
comment on column public.import_batches.completed_at is 'Time the batch reached a terminal status (FAILED / COMMITTED / ROLLED_BACK).';

-- WBS & master data
comment on column public.wbs.phase is 'EPC phase of the WBS branch (null for the project root / milestone nodes).';
comment on column public.disciplines.phase is 'EPC phase the discipline belongs to (for phase progress roll-up).';
comment on column public.subcontractors.scope is 'Scope of work of the subcontractor.';
comment on column public.subcontractors.contact_person is 'Main contact person.';
comment on column public.subcontractors.is_active is 'False when the subcontractor is demobilised.';

-- activities
comment on column public.activities.activity_name is 'Activity description.';
comment on column public.activities.phase is 'EPC phase (Engineering, Procurement, Construction, Pre-commissioning, Commissioning).';
comment on column public.activities.actual_start is 'Actual start date (on or before the data date).';
comment on column public.activities.actual_finish is 'Actual finish date (on or before the data date).';
comment on column public.activities.early_start is 'Early start from the CPM forward pass (P6 or Phase 6 calculation).';
comment on column public.activities.early_finish is 'Early finish from the CPM forward pass.';
comment on column public.activities.late_start is 'Late start from the CPM backward pass.';
comment on column public.activities.late_finish is 'Late finish from the CPM backward pass.';

-- baselines
comment on column public.schedule_baselines.status is 'DRAFT → APPROVED → SUPERSEDED. A locked baseline may only change status.';
comment on column public.schedule_baselines.approved_by is 'User who approved the baseline.';
comment on column public.schedule_baselines.approved_at is 'Approval time (required when status = APPROVED).';
comment on column public.schedule_baselines.locked_at is 'Lock time; set together with is_locked. Locked baselines are immutable.';

comment on column public.baseline_activities.activity_name is 'Activity description as baselined.';
comment on column public.baseline_activities.wbs_code is 'WBS code as baselined (kept as text so the baseline survives WBS changes).';
comment on column public.baseline_activities.activity_type is 'Activity type as baselined.';
comment on column public.baseline_activities.original_duration is 'Planned duration (working days) in the baseline.';
comment on column public.baseline_activities.planned_start is 'Baseline (planned) start.';
comment on column public.baseline_activities.planned_finish is 'Baseline (planned) finish.';
comment on column public.baseline_activities.total_float is 'Total float (working days) at the time of baselining.';
comment on column public.baseline_activities.budgeted_manhours is 'Budgeted manhours (progress weight) in the baseline.';
comment on column public.baseline_activities.physical_percent_complete is 'Physical % complete at the baseline data date (0 for an initial baseline).';

-- progress history
comment on column public.progress_updates.activity_status is 'Activity status as of the data date.';
comment on column public.progress_updates.physical_percent_complete is 'Physical % complete (0–100) as of the data date.';
comment on column public.progress_updates.actual_start is 'Actual start as reported (≤ data date).';
comment on column public.progress_updates.actual_finish is 'Actual finish as reported (≤ data date).';
comment on column public.progress_updates.entered_by is 'User who entered / imported the update.';

comment on column public.progress_snapshots.data_date is 'Data date of the snapshot.';
comment on column public.progress_snapshots.level is 'Aggregation level (project, phase, discipline, area, WBS, system).';
comment on column public.progress_snapshots.group_name is 'Display name of the group.';
comment on column public.progress_snapshots.planned_percent is 'Cumulative planned % (against the baseline) at the data date.';
comment on column public.progress_snapshots.actual_percent is 'Cumulative actual (earned) % at the data date.';
comment on column public.progress_snapshots.forecast_percent is 'Cumulative forecast % (null when not forecast).';
comment on column public.progress_snapshots.budgeted_manhours is 'Total budgeted manhours of the group (weighting basis).';
comment on column public.progress_snapshots.earned_manhours is 'Earned manhours = budgeted × actual %.';

-- manpower & registers
comment on column public.manpower_updates.category is 'Direct or indirect manpower.';
comment on column public.manpower_updates.planned_headcount is 'Planned headcount for the report date.';
comment on column public.manpower_updates.actual_headcount is 'Actual headcount on site / in office.';
comment on column public.manpower_updates.actual_manhours is 'Actual manhours spent in the period.';

comment on column public.constraints.title is 'Short title of the constraint.';
comment on column public.constraints.category is 'Constraint type (engineering, material, permit, workfront…).';
comment on column public.constraints.status is 'OPEN, IN_PROGRESS, CLOSED or CANCELLED (closed_date required when closed).';
comment on column public.constraints.priority is 'Priority for resolution.';
comment on column public.constraints.owner is 'Person / party responsible for removing the constraint.';
comment on column public.constraints.raised_date is 'Date the constraint was raised.';
comment on column public.constraints.resolution is 'How the constraint was resolved.';

comment on column public.risks.title is 'Short title of the risk.';
comment on column public.risks.category is 'Risk category (procurement, construction, HSE…).';
comment on column public.risks.cause is 'Cause of the risk.';
comment on column public.risks.effect is 'Effect on the project if the risk occurs.';
comment on column public.risks.probability is 'Probability score 1 (rare) – 5 (almost certain).';
comment on column public.risks.impact is 'Impact score 1 (negligible) – 5 (severe).';
comment on column public.risks.status is 'OPEN, MITIGATING, CLOSED or OCCURRED.';
comment on column public.risks.response_strategy is 'Response: avoid, mitigate, transfer or accept.';
comment on column public.risks.mitigation_plan is 'Planned mitigation actions.';
comment on column public.risks.owner is 'Risk owner.';
comment on column public.risks.identified_date is 'Date the risk was identified.';
comment on column public.risks.target_date is 'Target date for the response actions.';
comment on column public.risks.closed_date is 'Date the risk was closed.';
comment on column public.risks.cost_impact is 'Estimated cost impact (project currency).';

comment on column public.milestones.phase is 'EPC phase of the milestone.';
comment on column public.milestones.milestone_type is 'Contractual, key or internal milestone.';
comment on column public.milestones.baseline_date is 'Baseline (contract) date.';
comment on column public.milestones.weight_percent is 'Weight in a milestone payment / progress scheme (optional).';

-- audit log
comment on column public.audit_log.id is 'Sequential identifier (primary key).';
comment on column public.audit_log.table_name is 'Table that was changed.';
comment on column public.audit_log.action is 'INSERT, UPDATE or DELETE.';
comment on column public.audit_log.old_data is 'Row before the change (UPDATE / DELETE).';
comment on column public.audit_log.new_data is 'Row after the change (INSERT / UPDATE).';
comment on column public.audit_log.changed_by is 'User who made the change (auth.uid(); null for system / migration).';
comment on column public.audit_log.changed_at is 'Time of the change (UTC).';
