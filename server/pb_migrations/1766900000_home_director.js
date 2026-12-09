/// <reference path="../pb_data/types.d.ts" />
// Home Director (SA-2026-018, Sprint P3-1, T-109): flexible tasks and residential CMMS.
// App collections are prefixed `home_`, carry the synced-collection conventions (version / deleted /
// owner / origin_device) and are written ONLY through POST /api/sa/ops (null create/update/delete rules,
// owner-only reads). Dates are the owner's local calendar day as `YYYY-MM-DD`.
// HD-Q6: tasks_service_logs deliberately has NO root-cause, receipt or cost fields.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const DAY = "^$|^\\d{4}-\\d{2}-\\d{2}$";

    const markers = () => [
      { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
      { name: "deleted", type: "bool" },
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ];

    const synced = (name, fields, indexes) =>
      new Collection({
        type: "base",
        name,
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [...fields, ...markers()],
        indexes: [`CREATE INDEX idx_${name}_owner_updated ON ${name} (owner, updated)`, ...(indexes || [])],
      });

    const json = (name, maxSize) => ({ name, type: "json", maxSize: maxSize || 20000 });
    const num = (name, min, max) => ({ name, type: "number", onlyInt: true, min, max });
    const day = (name) => ({ name, type: "text", max: 10, pattern: DAY });
    const text = (name, max) => ({ name, type: "text", max: max || 120 });
    const select = (name, values, required) => ({ name, type: "select", required: !!required, maxSelect: 1, values });

    const CATEGORY = ["hvac", "plumbing", "appliances", "electrical", "exterior", "lawn", "vehicles", "safety"];
    const CRIT = ["protect", "keep_running", "nice"];
    const WHO = ["nick", "partner", "either", "kid1", "kid2", "outsource"];
    const PATTERN = ["specific", "repetitive"];

    app.save(
      synced("tasks_assets", [
        text("name", 120),
        select("category", CATEGORY, true),
        text("location", 120),
        text("make", 120),
        text("model_number", 120),
        text("serial_number", 120),
        day("installed_on"),
        day("warranty_until"),
        num("expected_life_years", 0, 200),
        json("consumables", 10000),
        text("preferred_contractor_id", 40),
        text("preferred_contractor_name", 120),
        select("status", ["running", "issue_open", "out_of_service"]),
        json("manual_file_ids", 5000),
        text("notes", 2000),
      ]),
    );

    app.save(
      synced("tasks_pm_rules", [
        text("asset", 40),
        text("title", 160),
        select("category", CATEGORY),
        select("criticality", CRIT),
        select("recurrence_mode", ["after_completion", "fixed"]),
        num("interval_days", 1, 3650),
        json("season_months", 1000),
        select("default_assignee", WHO),
        { name: "needs_dry", type: "bool" },
        num("estimated_min", 0, 1440),
        { name: "enabled", type: "bool" },
        text("notes", 2000),
      ]),
    );

    app.save(
      synced(
        "tasks_items",
        [
          select("kind", ["task", "chore", "pm", "issue", "outsource_call"], true),
          text("title", 200),
          text("notes", 2000),
          select("status", ["open", "scheduled", "done", "skipped"]),
          select("soft_window", ["today", "tomorrow", "this_week", "this_weekend", "this_month", "planned"]),
          day("planned_day"),
          day("hard_due_on"),
          num("estimated_min", 0, 1440),
          select("assignee", WHO),
          select("criticality", CRIT),
          text("asset", 40),
          text("pm_rule", 40),
          text("parent_task", 40),
          select("recurrence_mode", ["none", "after_completion", "fixed"]),
          num("interval_days", 1, 3650),
          { name: "needs_dry", type: "bool" },
          select("issue_pattern", PATTERN),
          select("impact", ["usable", "check_before_next_use", "out_of_service"]),
          text("contractor_id", 40),
          text("contractor_name", 120),
          text("scheduled_start", 40),
          text("agenda_event_id", 40),
          day("completed_on"),
        ],
        ["CREATE INDEX idx_tasks_items_owner_status ON tasks_items (owner, status)"],
      ),
    );

    app.save(
      synced(
        "tasks_service_logs",
        [
          text("asset", 40),
          text("task", 40),
          day("occurred_on"),
          text("summary", 500),
          select("actor", ["diy", "contractor"]),
          text("contractor_name", 120),
          select("issue_pattern", PATTERN),
        ],
        ["CREATE INDEX idx_tasks_service_logs_owner_asset ON tasks_service_logs (owner, asset)"],
      ),
    );

    app.save(
      synced(
        "tasks_weather_state",
        [text("key", 120), num("season_year", 2000, 2200), select("status", ["suppressed", "dismissed"]), text("cap_id", 200), day("updated_on")],
        ["CREATE INDEX idx_tasks_weather_state_owner_key ON tasks_weather_state (owner, key)"],
      ),
    );
  },
  (app) => {
    for (const name of ["tasks_weather_state", "tasks_service_logs", "tasks_items", "tasks_pm_rules", "tasks_assets"]) {
      app.delete(app.findCollectionByNameOrId(name));
    }
  },
);
