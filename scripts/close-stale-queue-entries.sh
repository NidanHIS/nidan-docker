#!/usr/bin/env bash
# Close stale OpenMRS service-queue entries (patients left "Waiting" for days).
#
# Why: queue entries that are never ended pile up, so the doctor's queue shows
# patients "waiting 1640h" and hides today's real patients.
#
# Safe by default: runs as a DRY RUN and only prints what it would change.
#
# Usage:
#   scripts/close-stale-queue-entries.sh                 # dry run
#   APPLY=1 scripts/close-stale-queue-entries.sh         # really end the entries
#   SET_AUTOCLOSE=1 APPLY=1 scripts/close-stale-queue-entries.sh
#        # also configure OpenMRS' built-in "Auto Close Visits Task"
#
# Settings (environment variables, all optional):
#   STALE_HOURS      entries older than this are stale            (default 24)
#   EXCLUDE_QUEUES   comma-separated queue names to leave alone    (default "IPD Care")
#   AUTOCLOSE_VISIT_TYPES  visit types the nightly task may close  (default "OPD Visit,ER Visit,Lab Visit")
#   DB_CONTAINER     OpenMRS MariaDB container                     (default nidan-openmrs-db)
#
# Cron example (nightly 01:30): see ./cronjob
set -euo pipefail

STALE_HOURS="${STALE_HOURS:-24}"
EXCLUDE_QUEUES="${EXCLUDE_QUEUES:-IPD Care}"
AUTOCLOSE_VISIT_TYPES="${AUTOCLOSE_VISIT_TYPES:-OPD Visit,ER Visit,Lab Visit}"
DB_CONTAINER="${DB_CONTAINER:-nidan-openmrs-db}"
APPLY="${APPLY:-0}"
SET_AUTOCLOSE="${SET_AUTOCLOSE:-0}"

if ! [[ "$STALE_HOURS" =~ ^[0-9]+$ ]]; then
  echo "STALE_HOURS must be a whole number" >&2; exit 1
fi

# Build a SQL list of excluded queue names: 'A','B'
excluded_sql=""
IFS=',' read -ra _q <<< "$EXCLUDE_QUEUES"
for name in "${_q[@]}"; do
  name="$(echo "$name" | sed "s/^ *//;s/ *$//;s/'/''/g")"
  [ -n "$name" ] && excluded_sql="${excluded_sql:+$excluded_sql,}'$name'"
done
[ -z "$excluded_sql" ] && excluded_sql="''"

run_sql() {
  docker exec -i "$DB_CONTAINER" sh -c 'mariadb -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" --table' 2>&1 \
    | grep -v -i 'password on the command line' || true
}

STALE_WHERE="e.ended_at IS NULL AND e.voided = 0
  AND e.started_at < NOW() - INTERVAL ${STALE_HOURS} HOUR
  AND q.name NOT IN (${excluded_sql})"

echo "== Stale queue entries (older than ${STALE_HOURS}h, excluding: ${EXCLUDE_QUEUES})"
run_sql <<SQL
SELECT q.name AS queue, COUNT(*) AS stale_entries,
       MIN(e.started_at) AS oldest, MAX(e.started_at) AS newest
FROM queue_entry e JOIN queue q ON q.queue_id = e.queue_id
WHERE ${STALE_WHERE}
GROUP BY q.name;
SQL

if [ "$APPLY" != "1" ]; then
  echo
  echo "Dry run only. Nothing changed. Re-run with APPLY=1 to end these entries."
else
  echo "== Ending stale entries"
  run_sql <<SQL
UPDATE queue_entry e JOIN queue q ON q.queue_id = e.queue_id
SET e.ended_at = NOW(),
    e.date_changed = NOW(),
    e.changed_by = (SELECT user_id FROM users WHERE system_id = 'daemon' LIMIT 1)
WHERE ${STALE_WHERE};
SELECT ROW_COUNT() AS entries_ended;
SQL
fi

if [ "$SET_AUTOCLOSE" = "1" ]; then
  types_sql="$(echo "$AUTOCLOSE_VISIT_TYPES" | sed "s/'/''/g")"
  echo
  echo "== visits.autoCloseVisitType (used by OpenMRS 'Auto Close Visits Task')"
  if [ "$APPLY" = "1" ]; then
    run_sql <<SQL
UPDATE global_property SET property_value = '${types_sql}'
WHERE property = 'visits.autoCloseVisitType';
SELECT property, property_value FROM global_property WHERE property = 'visits.autoCloseVisitType';
SQL
    echo "Restart openmrs-backend (or wait for the next nightly run) for the task to pick this up."
  else
    run_sql <<SQL
SELECT property, property_value AS current_value, '${types_sql}' AS would_become
FROM global_property WHERE property = 'visits.autoCloseVisitType';
SQL
  fi
fi
