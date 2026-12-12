-- Column documentation of the schedule version tables (comments only).
comment on column public.schedule_snapshot_activities.activity_id is 'Activity ID at capture.';
comment on column public.schedule_snapshot_activities.activity_name is 'Activity name at capture.';
comment on column public.schedule_snapshot_activities.wbs_code is 'WBS code at capture.';
comment on column public.schedule_snapshot_activities.activity_type is 'Activity type at capture.';
comment on column public.schedule_snapshot_activities.activity_status is 'Activity status at capture.';
comment on column public.schedule_snapshot_activities.original_duration is 'Original duration (working days) at capture.';
comment on column public.schedule_snapshot_activities.remaining_duration is 'Remaining duration (working days) at capture.';
comment on column public.schedule_snapshot_activities.baseline_start is 'BL Start at capture.';
comment on column public.schedule_snapshot_activities.baseline_finish is 'BL Finish at capture.';
comment on column public.schedule_snapshot_activities.current_start is 'Current start at capture.';
comment on column public.schedule_snapshot_activities.current_finish is 'Current finish at capture.';
comment on column public.schedule_snapshot_activities.actual_start is 'Actual start at capture.';
comment on column public.schedule_snapshot_activities.actual_finish is 'Actual finish at capture.';
comment on column public.schedule_snapshot_activities.total_float is 'P6 total float at capture.';
comment on column public.schedule_snapshot_activities.free_float is 'P6 free float at capture.';
comment on column public.schedule_snapshot_activities.physical_percent_complete is 'Physical % complete at capture.';
comment on column public.schedule_snapshot_relationships.relationship_type is 'Relationship type at capture.';
comment on column public.schedule_snapshot_relationships.lag is 'Lag (working days) at capture.';
