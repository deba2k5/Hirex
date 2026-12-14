"""Generates dashboards/hirex-overview.json. Run: python deploy/grafana/gen_dashboard.py"""
import json
import os

PROM = {"type": "prometheus", "uid": "prometheus"}
LOKI = {"type": "loki", "uid": "loki"}
panels = []
pid = 0


def nid():
    global pid
    pid += 1
    return pid


def row(title, y):
    panels.append({"type": "row", "title": title, "id": nid(), "collapsed": False,
                   "gridPos": {"h": 1, "w": 24, "x": 0, "y": y}})


def stat(title, expr, x, y, unit="none", w=3, thresholds=None, decimals=None):
    steps = thresholds or [{"color": "green", "value": None}]
    p = {
        "type": "stat", "title": title, "id": nid(), "datasource": PROM,
        "gridPos": {"h": 4, "w": w, "x": x, "y": y},
        "targets": [{"refId": "A", "expr": expr, "instant": True}],
        "fieldConfig": {"defaults": {"unit": unit, "thresholds": {"mode": "absolute", "steps": steps}}, "overrides": []},
        "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                    "colorMode": "value", "graphMode": "area", "textMode": "value", "justifyMode": "center"},
    }
    if decimals is not None:
        p["fieldConfig"]["defaults"]["decimals"] = decimals
    panels.append(p)


def ts(title, targets, x, y, unit="none", w=12, h=8, stack=False, desc=""):
    panels.append({
        "type": "timeseries", "title": title, "id": nid(), "datasource": PROM, "description": desc,
        "gridPos": {"h": h, "w": w, "x": x, "y": y},
        "targets": [{"refId": chr(65 + i), "expr": e, "legendFormat": l} for i, (e, l) in enumerate(targets)],
        "fieldConfig": {"defaults": {"unit": unit, "custom": {
            "lineWidth": 2, "fillOpacity": 18 if stack else 8, "showPoints": "never",
            "stacking": {"mode": "normal" if stack else "none", "group": "A"}}}, "overrides": []},
        "options": {"legend": {"displayMode": "list", "placement": "bottom"}, "tooltip": {"mode": "multi", "sort": "desc"}},
    })


def red(v):
    return [{"color": "green", "value": None}, {"color": "orange", "value": v[0]}, {"color": "red", "value": v[1]}]


NON_AI = 'route!~".*(questions|interview|cv|judge|assist).*"'
REQ = "hirex_http_request_duration_seconds"

y = 0
row("Overview", y); y += 1
stat("Replicas up", 'count(up{job="hirex-api"} == 1)', 0, y, thresholds=[{"color": "red", "value": None}, {"color": "green", "value": 1}])
stat("Requests / s", f"sum(rate({REQ}_count[2m]))", 3, y, "reqps", decimals=1)
stat("Error rate (5xx)", f'100 * sum(rate({REQ}_count{{status_code=~"5.."}}[5m])) / clamp_min(sum(rate({REQ}_count[5m])), 1e-9)', 6, y, "percent", thresholds=red([1, 2]), decimals=2)
stat("p95 latency (non-AI)", f"histogram_quantile(0.95, sum by (le) (rate({REQ}_bucket{{{NON_AI}}}[5m])))", 9, y, "s", thresholds=red([0.75, 1.5]), decimals=2)
stat("In flight", "sum(hirex_http_requests_in_flight)", 12, y)
stat("Live candidates", "max(hirex_live_candidates)", 15, y)
stat("Attempts running", "sum(max by (section) (hirex_exam_active_sessions))", 18, y)
stat("Firing alerts", 'count(ALERTS{alertstate="firing"}) or vector(0)', 21, y, thresholds=red([1, 3]))
y += 4

row("Traffic", y); y += 1
ts("Requests by status", [(f'sum by (status_code) (rate({REQ}_count[2m]))', "{{status_code}}")], 0, y, "reqps", stack=True)
ts("Latency (non-AI routes)", [
    (f"histogram_quantile(0.50, sum by (le) (rate({REQ}_bucket{{{NON_AI}}}[5m])))", "p50"),
    (f"histogram_quantile(0.95, sum by (le) (rate({REQ}_bucket{{{NON_AI}}}[5m])))", "p95"),
    (f"histogram_quantile(0.99, sum by (le) (rate({REQ}_bucket{{{NON_AI}}}[5m])))", "p99"),
], 12, y, "s")
y += 8
ts("Slowest routes (p95)", [(f"topk(8, histogram_quantile(0.95, sum by (le, route) (rate({REQ}_bucket[5m]))))", "{{route}}")], 0, y, "s")
ts("Busiest routes", [(f"topk(8, sum by (route) (rate({REQ}_count[5m])))", "{{route}}")], 12, y, "reqps")
y += 8

row("Exams", y); y += 1
ts("Attempts in progress by section", [("max by (section) (hirex_exam_active_sessions)", "{{section}}")], 0, y, stack=True, w=8)
ts("Attempt events / min", [("60 * sum by (event) (rate(hirex_exam_sessions_total[5m]))", "{{event}}")], 8, y, w=8)
ts("Proctoring flags / min", [("60 * sum by (type) (rate(hirex_proctor_violations_total[5m]))", "{{type}}")], 16, y, w=8, stack=True)
y += 8
ts("Sign-ups and logins / min", [("60 * sum by (event) (rate(hirex_auth_events_total[5m]))", "{{event}}")], 0, y, w=12)
ts("Live candidates", [("max(hirex_live_candidates)", "online")], 12, y, w=12)
y += 8

row("Dependencies: Groq AI, Judge0, question generation", y); y += 1
ts("Groq latency", [
    ("histogram_quantile(0.5, sum by (le) (rate(hirex_groq_request_duration_seconds_bucket[5m])))", "p50"),
    ("histogram_quantile(0.95, sum by (le) (rate(hirex_groq_request_duration_seconds_bucket[5m])))", "p95"),
], 0, y, "s", w=8)
ts("Groq outcomes / min", [
    ("60 * sum by (outcome) (rate(hirex_groq_request_duration_seconds_count[5m]))", "{{outcome}}"),
    ("60 * sum(rate(hirex_groq_rate_limited_total[5m]))", "429 (retried)"),
], 8, y, w=8)
ts("Judge0 runs / min by outcome", [("60 * sum by (outcome) (rate(hirex_judge0_run_duration_seconds_count[5m]))", "{{outcome}}")], 16, y, w=8, stack=True)
y += 8
ts("Judge0 latency p95 by language", [("histogram_quantile(0.95, sum by (le, language) (rate(hirex_judge0_run_duration_seconds_bucket[10m])))", "{{language}}")], 0, y, "s", w=8)
ts("New questions written / hour", [('3600 * sum by (round) (rate(hirex_question_generation_total{outcome="questions"}[30m]))', "{{round}}")], 8, y, w=8)
ts("Question generation time p95 / queue", [
    ("histogram_quantile(0.95, sum by (le, kind) (rate(hirex_question_generation_duration_seconds_bucket[30m])))", "p95 {{kind}}"),
    ("max(hirex_question_generation_queue)", "queue"),
], 16, y, "s", w=8)
y += 8

row("Runtime and database", y); y += 1
ts("Event loop lag p99 per replica", [("hirex_nodejs_eventloop_lag_p99_seconds", "{{instance_id}}")], 0, y, "s", w=6)
ts("Heap used per replica", [("hirex_nodejs_heap_size_used_bytes", "{{instance_id}}")], 6, y, "bytes", w=6)
ts("CPU per replica", [("rate(hirex_process_cpu_seconds_total[2m])", "{{instance_id}}")], 12, y, "percentunit", w=6)
ts("Mongo connections in use / pool wait p95", [
    ("hirex_mongo_pool_checked_out", "in use {{instance_id}}"),
    ("histogram_quantile(0.95, sum by (le) (rate(hirex_mongo_pool_wait_seconds_bucket[5m])))", "wait p95 (s)"),
], 18, y, w=6)
y += 8
ts("nginx connections", [("nginx_connections_active", "active"), ("nginx_connections_waiting", "waiting")], 0, y, w=12)
ts("nginx requests / s", [("rate(nginx_http_requests_total[2m])", "requests")], 12, y, "reqps", w=12)
y += 8

row("Logs", y); y += 1
panels.append({
    "type": "timeseries", "title": "Log volume by level", "id": nid(), "datasource": LOKI,
    "gridPos": {"h": 7, "w": 24, "x": 0, "y": y},
    "targets": [{"refId": "A", "expr": 'sum by (level) (count_over_time({service=~"api|nginx"} [1m]))', "legendFormat": "{{level}}"}],
    "fieldConfig": {"defaults": {"custom": {"drawStyle": "bars", "fillOpacity": 60, "stacking": {"mode": "normal"}}}, "overrides": []},
})
y += 7
panels.append({
    "type": "logs", "title": "Errors and warnings (API)", "id": nid(), "datasource": LOKI,
    "gridPos": {"h": 12, "w": 24, "x": 0, "y": y},
    "targets": [{"refId": "A", "expr": '{service="api", level=~"error|warn"}'}],
    "options": {"showTime": True, "wrapLogMessage": True, "prettifyLogMessage": False, "enableLogDetails": True, "sortOrder": "Descending"},
})
y += 12
panels.append({
    "type": "logs", "title": "Slow or failed requests at the edge (nginx, > 2 s or 5xx)", "id": nid(), "datasource": LOKI,
    "gridPos": {"h": 10, "w": 24, "x": 0, "y": y},
    "targets": [{"refId": "A", "expr": '{service="nginx"} | json | rt > 2 or status >= 500'}],
    "options": {"showTime": True, "wrapLogMessage": True, "enableLogDetails": True, "sortOrder": "Descending"},
})

dashboard = {
    "uid": "hirex-overview", "title": "Hirex · Platform overview", "tags": ["hirex"],
    "timezone": "browser", "schemaVersion": 39, "version": 1, "editable": False,
    "refresh": "15s", "time": {"from": "now-1h", "to": "now"},
    "panels": panels, "templating": {"list": []}, "annotations": {"list": []},
}
out = os.path.join(os.path.dirname(__file__), "dashboards", "hirex-overview.json")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "w", encoding="utf-8") as f:
    json.dump(dashboard, f, indent=2)
print(f"wrote {out}: {len(panels)} panels")
