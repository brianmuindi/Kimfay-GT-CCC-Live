import type { Tone } from "./format";

export interface Checkpoint { time: string; focus: string }
export interface ScheduleItem { time: string; label: string; focus: string; notify_at: string; uploaded: boolean; pulled: string | null }
export interface FocusStat { cases: number; value: number; outlets: number; target: number | null; achievement: number | null; tone?: Tone; not_sold_by?: string[] }
export interface Order { id: string; time: string; customer: string; lines: number; cases: number; value: number }
export interface HistoryPoint { time: string; label: string; slot: string; check_ins: number; productive: number; sales: number }

export interface Rep {
  key: string; rep: string; sfa_id: string; subregion: string; route: string;
  planned_visits: number; actual_visits: number; unique_visits: number; productive_calls: number;
  order_lines: number; orders: number; outlets_bought: number;
  sales: number; daily_target: number | null; achievement: number | null; achievement_vs_pace: number | null;
  expected_by_now: number | null; pace_gap: number | null; avg_order_value: number | null; sales_per_hour: number | null;
  projected_sales: number | null; projected_achievement: number | null; last_order: Order | null;
  hourly_sales: { hour: number; sales: number }[];
  checkin_rate: number | null; productivity: number | null; lppc: number | null; lppc_target: number | null;
  tone_achievement: Tone; tone_projection: Tone; tone_checkin_rate: Tone; tone_productivity: Tone; tone_lppc: Tone;
  first_checkin: string; last_activity: string; working_time: string; state: string; tone_state: Tone;
  quiet: boolean; quiet_reason: string | null; late_sync: { orders: number; max_minutes: number } | null;
  status_note: { category: string; notes: string } | null; leave?: { category: string; status: string; approved: boolean; from: string; to: string; dates: string; label: string; approved_by: string; notes: string; id?: string; source?: "CCC" | "SFA" } | null; away_soon?: string | null; on_leave?: boolean; flags: string[]; history: HistoryPoint[]; orders_list: Order[];
  focus: Record<string, FocusStat>; delta: { check_ins: number; productive: number; sales: number; since: string } | null;
  sales_rank: number | null; achievement_rank: number | null; active_in_region: number;
}

export interface Area {
  reps_on_leave?: string[];
  area: string; level: "region" | "subregion"; reps_total: number; reps_active: number;
  planned_visits: number; actual_visits: number; checkin_rate: number | null; productive_calls: number;
  productivity: number | null; order_lines: number; lppc: number | null; sales: number; daily_target: number | null;
  achievement: number | null; achievement_vs_pace: number | null; pace_gap: number | null; orders: number;
  projected_sales: number; projected_achievement: number | null; avg_order_value: number | null;
  hourly_sales: { hour: number; sales: number }[];
  tone_achievement: Tone; tone_projection: Tone; tone_checkin_rate: Tone; tone_productivity: Tone; tone_lppc: Tone;
  focus: Record<string, FocusStat & { tone: Tone; not_sold_by: string[] }>;
  issues_reported: number; issues_open: number; issues_resolved: number; issues_overdue: number;
}

export interface Issue {
  id: number; data_date: string; subregion: string; rep: string; issue_type: string; detail: string; intervention: string;
  owner: string; deadline: string; status: string; verification: string; source: string; overdue: boolean; state: string;
  logged: string; deadline_label: string;
}

export interface Settings {
  app_name: string; checkpoints: Checkpoint[]; notify_lead_minutes: number; day_start: string; first_checkin_by?: string; day_end: string;
  thresholds: Record<string, { label: string; good: number; watch: number }>; regions: Record<string, string[]>;
  default_region: string; target_cover: Record<string, string>; rep_assignments?: Record<string, string>; subregion_names?: Record<string, string>; focus_lines: { name: string }[];
  playbook: Record<string, [string, string]>; active_window_minutes: number; working_weekdays: number[]; selling_days: Record<string, number>;
  leaderboard?: LeaderboardScoring;
  mygt?: MyGtSettings;
}
/** MyGTApp targets and Road to 30K goals (Settings). */
export interface MyGtSettings {
  adherence_target: number; active_target: number | null; active_per_day?: number; coverage_per_day?: number; rotation_subregions?: string[]; dormant_days: number; order_grace?: number;
  road: { title: string; goal: number; goal_month: string; regions: Record<string, number>; growth?: Record<string, number>; route_stretch?: number; rep_min?: number; rep_max?: number; baseline_from?: string; baseline_to?: string; mapped_outlets: number | null; new_routes_outlets: number | null };
}
/** The outlets in one channel (Customers → Channels). */
export interface MyChannelOutlets { channel: string; period: string; from: string; to: string; sales: number;
  outlets: { id: string; name: string; location: string; reps: string[]; sales: number; lines: number; orders: number; last: string | null; last_label: string | null }[] }
/** One outlet on the route screen. */
export interface MyRouteOutlet { id: string; name: string | null; lines: number; value: number; time: string | null; off_plan: boolean; status: "ordered" | "off_plan" | "to_visit"; days_since: number | null; route?: string | null }
export interface MyRouteData {
  day: string; day_label: string; rep_key: string; rep: string; routes: string[]; route_outlets: number; first_checkin: string | null;
  counts: { planned: number; visited: number; on_plan: number; ordered: number; productive: number; off_plan: number; off_route_requests: number; to_visit: number; to_visit_listed?: number; no_order_visits: number };
  adherence: number | null; dormant_days: number; dormant_on_plan: number; has_todo_list: boolean; outlets: MyRouteOutlet[];
  /** adherence on active outlets only: planned active outlets, how many visited, and lapsed ones left out */
  active?: { planned: number; visited: number; lapsed: number; since: string; since_label: string } | null;
}
export interface MyLapsedOutlet { shop_id: string; shop: string; routes: string[]; days: string[]; last_order: string | null; check: { status: "active" | "closed"; note: string | null; by: string | null; at: string } | null }
export interface MyLapsedData { available: boolean; since: string; since_label?: string; on_route?: number; active?: number; lapsed?: number; to_confirm?: number; closed?: number; outlets: MyLapsedOutlet[] }
export interface MyRoadData {
  title: string; goal: number; goal_month: string; goal_label: string; month: string; month_label: string; current: number;
  baseline?: number; baseline_label?: string; baseline_from?: string; baseline_to?: string;
  last_full_month: string | null; last_full_label: string | null; last_full: number; share: number; per_month: number; months_left: number; gap: number;
  actuals: { month: string; label: string; value: number; partial: boolean }[]; milestones: { month: string; label: string; goal: number }[];
  levers: { key: string; label: string; sub: string; value: number | null }[];
  regions: { region: string; current: number; last: number; goal: number | null; factor?: number | null; custom?: boolean; reps_last?: number;
    reps_goal?: number | null; new_routes?: number; route?: number;
    reps?: { key: string; rep: string; subregion: string; last: number; current: number; goal: number | null; per_month: number | null; route?: number | null; cap?: number; floored?: boolean; at_max?: boolean }[] }[];
  history_from: string | null;
  /** rep-first goals: national goal ÷ all reps' outlets last full month; reps_goal = the reps' goals added up */
  growth?: number | null; reps_goal?: number; new_routes?: number; new_reps?: number | null; typical_cap?: number | null; route_stretch?: number; rep_min?: number; rep_max?: number;
  /** the viewer's own part: a DSR's goal, an ASM/RSM's area and reps. "national" for NSM, viewer and admin. */
  scope?: RoadScope;
}
export interface RoadTotals { title: string; last: number; current: number; goal: number | null; share: number | null; per_month: number | null; reps_without_history?: number }
export interface RoadRep { key: string; rep: string; subregion: string; region: string; last: number; current: number; goal: number | null; share: number | null; per_month: number | null }
export type RoadScope =
  | { level: "national" }
  | ({ level: "rep"; missing?: boolean; rep?: RoadRep; context?: RoadTotals } & Partial<RoadTotals>)
  | ({ level: "area" | "region"; subregions: (RoadTotals & { name: string })[]; reps: RoadRep[] } & RoadTotals);
export type ScoreKpi = "achievement" | "productivity" | "lppc" | "coverage" | "contribution";
export interface LeaderboardScoring { mode?: "hit" | "ratio"; cap: number; kpis: Record<ScoreKpi, { label: string; weight: number; target: number }> }

export interface ActionItem {
  message?: string | null;
  id: string; type: "rep" | "issue"; rep_key: string | null; issue_id?: number; rep: string; subregion: string; supervisor: string | null;
  primary: string; tone: Tone; flags: { label: string; tone: Tone }[]; evidence: string[]; at_stake: number | null;
  needed_by_next: number | null; orders_needed?: number | null; aov_used?: number | null; action: string; action_full: string; owner: string;
  deadline: string; deadline_time?: string; state: string; sales: number | null; issue_type?: string; issue_detail?: string;
}
export interface ActionArea {
  items: ActionItem[];
  summary: { count: number; overdue: number; at_stake: number; not_active: number; logged: string[]; dismissed: string[]; deadline: string };
}

export interface DaySummary { headline: string; verdict: string; tone: Tone; positives: string[]; improvements: string[]; questions: string[]; more_questions?: string[]; kinds?: string[] }
export interface LeaveEntry { id: string; source: "CCC" | "SFA"; rep_key: string; rep: string; category: string; status: string; from: string; to: string; note: string; by: string }
export interface RepExit { rep_key: string; rep: string; left_on: string; note: string; set_by: string }
export interface RepStatus { day: string; reps: { key: string; rep: string; subregion: string }[]; leave: LeaveEntry[]; exits: RepExit[] }
export interface LppcStats { orders: number; lines: number; lppc: number | null; single: number; single_share: number | null; four_plus_share: number | null; cats_per_order: number | null }
export interface OneLiner { outlet: string; bought: string; product: string; value: number; offer: string }
export interface LppcRep { key: string; rep: string; subregion: string; target: number | null; today: LppcStats; prev: LppcStats; week: { day: string; label: string; lppc: number | null; orders: number }[]; one_liners: OneLiner[]; one_liners_prev: OneLiner[] }
export interface LppcMessage { key: string; rep: string; one_liners: number; text: string }
export interface LppcData {
  empty?: boolean; day: string; day_label: string; prev_day: string | null; prev_label: string | null; benchmark: number;
  team: { today: LppcStats; prev: LppcStats }; reps: LppcRep[]; messages: { day: LppcMessage[]; prev: LppcMessage[] };
  repair: Record<string, RepairPlan>;
  fix_today?: FixToday[];
}
export interface FixToday { key: string; rep: string; count: number; latest: string | null; items: (OneLiner & { time: string | null })[]; text: string }
export interface Objection { product: string; reason: "Price" | "Stock" | "Demand" | "Competition" | "Other" | ""; note: string }
export interface SavedPlan { commitment: string; support: string; objections: Objection[]; by: string | null; at: string | null }
export interface DayOutcome { orders: number; lines: number; lppc: number | null; focus_lines: number }
export interface RepairPlan {
  flagged: boolean;
  performance: { lppc: number; orders: number; lines: number; days: number; baseline: number; current: number; step: number; file_target: number | null; gap: number; achieved: number | null };
  diagnosis: { top_skus: { sku: string; share: number }[]; concentration: number | null; missing: string[]; focus: { name: string; rep: number; area: number } };
  priority_skus: { sku: string; category: string; why: string }[];
  outlets: { outlet: string; lines: number; bought: string; offer: string; day: string }[];
  support_person: string | null;
  outcome: { prev: DayOutcome; day: DayOutcome };
  plan: SavedPlan | null; plan_prev: SavedPlan | null; script: string;
}
export interface BoardRow {
  key: string; rep: string; subregion: string; region: string; sales: number; target: number; achievement: number | null; lppc: number | null;
  productivity: number | null; coverage: number | null; visits: number; planned: number; orders: number; days_worked: number; days: number; eligible?: boolean;
}
export interface Board {
  period: "day" | "week" | "month" | "quarter" | "year"; label: string; from: string; to: string; days_loaded: number; data_from: string; partial: boolean;
  prev: { from: string; to: string; label: string; days_loaded: number } | null; rows: BoardRow[];
  prev_rows: Pick<BoardRow, "key" | "sales" | "achievement" | "lppc" | "productivity" | "coverage">[]; area: string; day: string;
}
export type KeyStatus = "Lapsing" | "Missed" | "Due today" | "Due this week" | "Bought today" | "On track";
export type KeyTrend = "Growing" | "Steady" | "Declining" | "Dropping" | "New";
export interface KeyDup { ids: string[]; level: "Confirmed" | "Possible"; keep: string }
export interface KeyOutlet {
  rank: number; id: string; outlet: string; segment: string; location: string; tier: "A" | "B"; sales: number; share: number; cum_share: number;
  rep_rank: number; rep_sales: number; rep_share: number; key_for: number;
  prev_sales: number | null; change: number | null; trend: KeyTrend | null; weeks: number[];
  orders: number; lines_per_order: number; avg_order: number; first: string; last: string; since: number; avg_gap: number | null; regularity: number | null;
  next: string; cycle: number; cycle_source: "history" | "route"; cycle_label: string; status: KeyStatus;
  rep_key: string; rep: string; subregion: string; other_reps: string[]; route: string; buys: { category: string; value: number }[];
  categories: number; not_buying: string[]; upside: number; upside_by_line: Record<string, number>; duplicate: KeyDup | null;
}
export interface KeyLost {
  id: string; outlet: string; segment: string; location: string; prev_sales: number; sales: number; status: "Buying less" | "Stopped buying";
  last: string | null; rep_key: string; rep: string; subregion: string; other_reps: string[]; duplicate: KeyDup | null;
}
export interface KeyTask {
  rep_key: string; rep: string; subregion: string; outlets: number; tier_a: number; sales: number; prev_sales: number; share: number;
  lapsing: number; missed: number; due_today: number; due_soon: number; bought_today: number; declining: number; slipping: number; upside: number;
  rep_sales: number; top5_share: number | null; key_share_of_rep: number | null; change: number | null; lost: string[]; items: string[]; message: string;
  buying: number; key_rate: number | null; key_sales: number; tier_a_sales?: number;
}
export interface KeySegment { segment: string; outlets: number; key: number; sales: number; key_sales: number; prev_sales: number; share: number; key_rate: number | null; avg_key_sales: number | null; change: number | null }
export interface KeyMonthRep {
  rep_key: string; rep: string; subregion: string; inactive: boolean; base_rep_sales: number; base_outlets: number; bought: number; not_bought: number; via_other: number;
  tier_a: number; tier_a_bought: number; base_sales: number; current_sales: number; not_bought_sales: number; rate: number | null; tier_a_rate: number | null;
  /** outlets that should have bought by today given their rhythm, and the gap (bought − expected, negative = behind) */
  expected: number; expected_rate: number | null; gap: number; on_pace: boolean; overdue: number; due_later: number; overdue_sales: number;
}
export interface KeyMonthRow {
  rep_key: string; rep: string; subregion: string; rank: number; tier: "A" | "B"; id: string; outlet: string; segment: string; location: string;
  base_sales: number; base_orders: number; base_share: number; cum_share: number; bought: boolean; orders: number; sales: number; last_order: string | null;
  via: string[]; via_other: boolean; last_any: string | null; days_since: number | null; duplicate: KeyDup | null;
  /** usual days between orders (from last month), the date it should have bought by, and where it stands */
  cycle: number; due_by: string; due_to?: string; status: "Bought" | "Overdue" | "Due later"; base_order_days: number;
}
export interface KeyMonth {
  base_from: string; base_to: string; base_label: string; current_from: string; current_to: string; current_label: string;
  days_into_month: number; days_in_month: number; base_complete: boolean; reps: KeyMonthRep[]; outlets: KeyMonthRow[];
  totals: { base_outlets: number; bought: number; not_bought: number; via_other: number; tier_a: number; tier_a_bought: number; base_sales: number; current_sales: number;
    not_bought_sales: number; unique_outlets: number; rate: number | null; tier_a_rate: number | null;
    expected: number; expected_rate: number | null; gap: number; on_pace: boolean; overdue: number; due_later: number; overdue_sales: number };
}
export interface KeyOutletsData {
  empty?: boolean; day: string; from: string; prev_from: string; prev_to: string; prev_days: number; prev_scaled: boolean; days_loaded: number; window_days: number;
  data_from: string; orders_from: string; trend_ready: boolean; outlets_buying: number; key_count: number; basis: "rep"; reps_count: number; rep_key_sales: number;
  key_sales: number; total_sales: number; prev_total_sales: number | null; prev_key_sales: number | null; key_share_of_outlets: number | null;
  tiers: { A: number; B: number; A_sales: number }; status: Record<KeyStatus, number>; trends: Record<KeyTrend, number>;
  risk: { slipping: number; lost_sales: number; overdue_orders: number; upside: number; duplicates: number };
  concentration: { curve: { x: number; y: number }[]; marks: { share: number; outlets: number; outlet_share: number }[] };
  segments: KeySegment[]; weekly: { week_end: string; week_start: string; key: number; other: number; loaded: boolean }[];
  lost: KeyLost[]; lost_count: number; outlets: KeyOutlet[]; tasks: KeyTask[]; area: string; month: KeyMonth;
}
export interface DupMember {
  id: string; name: string; category: string; location: string; reps: string[]; routes: string[]; orders: number; sales: number;
  first: string; last: string; lat: number; lon: number;
}
export interface DupGroup {
  group: number; level: "Confirmed" | "Possible"; subregion: string; spread: number; sales: number; same_rep: boolean;
  rep: string; rep_key: string; keep: string; members: DupMember[];
}
export interface DupRep { rep_key: string; rep: string; subregion: string; groups: number; confirmed: number; extra_ids: number; items: number[]; message: string }
export interface DupSub { subregion: string; groups: number; confirmed: number; possible: number; ids: number; extra_ids: number; same_rep: number; sales: number }
export interface DuplicateOutletsData {
  empty?: boolean; day: string; radius: number; data_from: string; data_to: string; lines: number; lines_with_gps: number; outlets_checked: number;
  groups_count: number; confirmed: number; ids: number; extra_ids: number; same_rep: number; groups: DupGroup[]; reps: DupRep[]; by_subregion: DupSub[]; area: string;
}
export type KeyRegionSummary = Omit<KeyOutletsData, "outlets" | "lost" | "concentration" | "weekly" | "segments" | "tasks"> & {
  region: string; subregions: string[]; tasks: Omit<KeyTask, "items" | "message">[]; month: Omit<KeyMonth, "outlets">;
};
export interface MyRep {
  key: string; rep: string; subregion: string; region: string; active: { period: number; last30: number; universe: number | null; month: number; target: number | null };
  target: number | null; daily_target: number | null; abv: number | null; abv_target: number | null;
  lppc: number | null; lines: number; orders: number; productivity: number | null; visits: number; buying: number;
  adherence: number | null; planned: number; on_plan: number; on_route_share: number | null; off_route: number; sales: number; days_worked: number; days: number;
  unique_visits?: number; lapsed_planned?: number; adherence_active?: boolean;
  /** latest day: first check-in (HH:MM) and the PJP route names */
  first_checkin?: string | null; routes_today?: string[];
  trend: { day: string; label: string; sales: number; abv: number | null; lppc: number | null; productivity: number | null; adherence: number | null; active: number; worked: boolean }[];
}
export interface MyAreaAgg { name: string; reps: number; active: number | null; lppc: number | null; adherence: number | null; productivity: number | null }
export type MyKpi = "sales" | "abv" | "active" | "lppc" | "adherence" | "productivity";
export interface MyArea { subregion: MyAreaAgg; region: MyAreaAgg; rank: Record<MyKpi, { rank: number; of: number } | null> }
export interface MyData {
  period: "day" | "week" | "month"; from: string; to: string; days: number; month_pace: number; label: string; day: string; as_of: string | null;
  targets: { lppc: number; productivity: number; adherence: number; active_day?: number; coverage_day?: number }; reps: MyRep[]; area?: MyArea | null; first_checkin_by?: string; selling_days?: number;
  me: { name: string; role: User["role"]; role_label: string; rep_key: string | null };
}
export interface MyAlertRep { rep: string; subregion: string; score: number; sales: number; achievement: number | null; lppc: number | null; productivity: number | null }
export interface MyAlertRegion {
  region: string; reps: number; as_of: string;
  late: { rep: string; subregion: string; time: string; late_by: number }[];
  missing: { rep: string; subregion: string; since: string | null; note: string | null; planned: number }[];
  performance: { sales: number; target: number | null; achievement: number | null; lppc: number | null; productivity: number | null; coverage: number | null; active: number | null; total: number | null };
  top: MyAlertRep[]; bottom: MyAlertRep[];
}
export interface MyAlertsData {
  day: string; day_label: string; is_today: boolean; now: string | null; first_checkin_by: string; noon: string; eod: string;
  noon_ready: boolean; eod_ready: boolean; counts: { late: number; missing: number }; regions: MyAlertRegion[];
  messages: { late: string; missing: string; eod: string };
}
export interface MyUnvisitedOutlet { shop_id: string; shop: string; route: string | null; dates: { day: string; label: string }[]; lapsed?: boolean; last_order?: string | null; lapsed_days?: number | null; lapsed_plus?: boolean }
export interface MyUnvisitedRep { key: string; rep: string; subregion: string; count: number; distinct: number; outlets: MyUnvisitedOutlet[]; lapsed?: MyUnvisitedOutlet[]; lapsed_count?: number }
export interface MyUnvisitedData {
  available: boolean; period: "day" | "week" | "month"; from: string; to: string; is_today: boolean; label: string; total: number; distinct: number;
  leave_days_left_out: number; regions: { region: string; count: number; distinct: number; lapsed?: number; reps: MyUnvisitedRep[] }[];
  lapsed?: number; active_since?: string | null;
}
export interface MyKeyOutlet { id: string; outlet: string; segment: string; location: string; status: "Overdue" | "Due later"; tier: string; base_sales: number; due_by: string; due_to?: string; cycle: number; last_any: string | null; days_since: number | null }
export interface MyKeyRep {
  key: string; rep: string; subregion: string; inactive: boolean; base_outlets: number; bought: number; rate: number | null; expected: number; on_pace: boolean;
  overdue: number; due_later: number; base_sales: number; current_sales: number; not_bought_sales: number; outlets: MyKeyOutlet[];
}
export interface MyKeyRegion { region: string; base_outlets: number; bought: number; rate: number | null; expected: number; overdue: number; due_later: number; not_bought_sales: number; reps: MyKeyRep[] }
export interface MyKeyData {
  empty?: boolean; base_label: string; current_label: string; days_into_month: number; days_in_month: number; base_complete: boolean; grace?: number;
  base_outlets: number; bought: number; rate: number | null; expected: number; overdue: number; due_later: number; not_bought_sales: number; regions: MyKeyRegion[];
}
export interface MyChannel { name: string; sales: number; lines: number; outlets: number; orders: number; prev_sales: number; prev_outlets: number; share: number | null; abv: number | null; lppc: number | null; change: number | null }
export type MyOwner = "kimfay" | "partner";
export interface MyCategory { name: string; owner: MyOwner; sales: number; prev_sales: number; share: number | null; change: number | null }
export interface MyProduct { name: string; brand: string; owner: MyOwner; category: string; sales: number; prev_sales: number; outlets: number; cases: number; share: number | null; change: number | null; diff: number }
export interface MyCustomersData {
  period: "day" | "week" | "month"; label: string; prev_label: string; from: string; to: string;
  channels: { rows: MyChannel[]; sales: number; prev_sales: number };
  products: { sales: number; count: number; categories: MyCategory[];
    owners: { key: MyOwner; label: string; sales: number; prev_sales: number; share: number | null; change: number | null; products: number; brands: { name: string; sales: number }[]; categories: MyCategory[] }[]; top: MyProduct[]; risers: MyProduct[]; fallers: MyProduct[]; reach: MyProduct[] };
  key: MyKeyData; regions: string[]; region: string | null;
}
export interface QuestionKind { kind: string; group: string; topic: string; when: string; check: string; wordings: string[] }
export type PromiseStatus = "kept" | "missed" | "open" | "noted";
export interface PromiseItem { question: string; answer: string; answered_by: string | null; tags: string[]; status: PromiseStatus; evidence: string }
export interface RepPromises { prev_day: string; prev_label: string; items: PromiseItem[]; outlets: { name: string; bought: boolean; time: string | null }[]; kept: number; missed: number; open: number }
export interface CoachingLogEntry { day: string; day_label: string; question: string; answer: string; answered_by: string | null; tags: string[]; check: { status: PromiseStatus; evidence: string; on_label: string } | null }
export interface CoachingLogRep { key: string; rep: string; subregion: string; region: string; answers: number; days: number; kept: number; missed: number; open: number; tags: Record<string, number>; entries: CoachingLogEntry[] }
export interface CoachingLog { days: string[]; from_label?: string; to_label?: string; reps: CoachingLogRep[]; reasons: { tag: string; count: number; reps: string[]; examples: { rep: string; day_label: string; answer: string }[] }[]; totals: { answers: number; reps: number; kept: number; missed: number; open: number } }
export interface CoachingAnswer { id: number; data_date: string; rep_key: string; question_key: string; question: string; answer: string; answered_by: string | null; updated_at: string }

export interface CmpStats {
  sales: number; daily_target: number | null; achievement: number | null; achievement_vs_pace: number | null; productivity: number | null;
  lppc: number | null; actual_visits: number; planned_visits: number; checkin_rate: number | null; orders: number; avg_order_value: number | null;
  productive_calls: number; reps_active?: number; reps_total?: number; outlets_bought?: number; first_checkin?: string; active?: boolean;
  focus: Record<string, number | null>;
}
export interface CmpSide { as_of: string; as_of_label: string; areas: Record<string, CmpStats>; reps: Record<string, CmpStats> }
export interface Comparison { prev_day: string; prev_label: string; same_time: CmpSide | null; close: CmpSide | null }

export interface Dashboard {
  day: string; days: string[]; regions: Record<string, string[]>; region: string; subregion: string | null; subregions: string[];
  settings: Settings; schedule: ScheduleItem[]; cache: string; computed_at: string; empty?: boolean; user?: User;
  as_of: string; as_of_label: string; visits_as_of?: string; visits_as_of_label?: string; elapsed: number; selling_days: number; month: string; targets_loaded: boolean;
  next_checkpoint: { time: string; label: string; focus: string } | null; snapshots: { time: string; label: string; slot: string }[];
  areas: Area[]; all_regions: (Pick<Area, "area" | "reps_total" | "reps_active" | "checkin_rate" | "productivity" | "sales" | "daily_target" | "achievement" | "tone_achievement" | "tone_productivity"> & { subregions: number })[];
  reps: Rep[]; issues: Issue[]; focus_lines: string[]; hours: number[]; actions: Record<string, ActionArea>; summary: { areas: Record<string, DaySummary>; reps: Record<string, DaySummary> }; compare: Comparison | null; promises: Record<string, RepPromises>;
  timeline: { time: string; label: string; slot: string; areas: Record<string, { sales: number; check_ins: number; productive: number; target: number | null; active: number }> }[];
}

export interface UploadResult { filename: string; kind: string | null; label: string | null; status: string; message: string; data_date: string | null; pulled_at: string | null }

export interface User {
  id: number; name: string; email: string; role: "admin" | "nsm" | "rsm" | "asm" | "dsr" | "viewer"; role_label: string;
  regions: string[]; subregions: string[]; active: boolean; rep_key?: string | null;
  /** signed in with a password an admin set: must choose their own before using the app */
  must_change_password?: boolean;
  can: { upload: boolean; settings: boolean; users: boolean; all_regions: boolean; issues: boolean; dashboard?: boolean };
}

export interface SfaRun { uploaded_at: string; data_date: string; status: string; message: string | null; rows: number | null }
/** One row of a user import sheet, as typed in Excel or CSV. */
export interface ImportUserRow { name: string; email: string; role: string; regions: string; subregions: string; rep: string; password: string; active: string }
export interface ImportUsersResult {
  dry_run: boolean; created: number; ok: number; problems: number;
  rows: { row: number; name: string; email: string; role: string | null; role_label: string; regions: string[]; subregions: string[]; rep_key: string | null; active: boolean; errors: string[]; created?: boolean; password?: string }[];
}

const TOKEN = "ccc:token";
export const getToken = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
export const setToken = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* storage blocked */ } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const r = await fetch(path, { ...init, headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  if (r.status === 401 && !path.endsWith("/login")) {
    setToken(null);
    window.dispatchEvent(new Event("ccc:signed-out"));
  }
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).message || msg; } catch { /* not json */ }
    throw new Error(msg);
  }
  return r.json();
}

const json = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

export const api = {
  saveLppcPlan: (body: { day: string; rep_key: string; rep: string; commitment: string; support: string; objections: Objection[] }) =>
    request<{ ok: boolean }>(`/api/lppc/plan`, json(body, "PUT")),
  leaderboard: (p: { period: string; area: "region" | "all"; day?: string | null; region?: string | null; subregion?: string | null }) => {
    const q = new URLSearchParams({ period: p.period, area: p.area });
    if (p.day) q.set("day", p.day);
    if (p.region) q.set("region", p.region);
    if (p.subregion) q.set("subregion", p.subregion);
    return request<Board>(`/api/leaderboard?${q}`);
  },
  keyOutlets: (p: { area: "region" | "all"; day?: string | null; region?: string | null; subregion?: string | null }) => {
    const q = new URLSearchParams({ area: p.area });
    if (p.day) q.set("day", p.day);
    if (p.region) q.set("region", p.region);
    if (p.subregion) q.set("subregion", p.subregion);
    return request<KeyOutletsData>(`/api/key-outlets?${q}`);
  },
  keyOutletsSummary: (day?: string | null) => request<{ day: string; regions: KeyRegionSummary[] }>(`/api/key-outlets/summary${day ? `?day=${day}` : ""}`),
  duplicateOutlets: (p: { area: "region" | "all"; day?: string | null; region?: string | null; subregion?: string | null }) => {
    const q = new URLSearchParams({ area: p.area });
    if (p.day) q.set("day", p.day);
    if (p.region) q.set("region", p.region);
    if (p.subregion) q.set("subregion", p.subregion);
    return request<DuplicateOutletsData>(`/api/duplicate-outlets?${q}`);
  },
  my: (period: "day" | "week" | "month") => request<MyData>(`/api/my?period=${period}`),
  myAlerts: () => request<MyAlertsData>("/api/my/alerts"),
  myRoute: (rep?: string | null) => request<MyRouteData>(`/api/my/route${rep ? `?rep=${encodeURIComponent(rep)}` : ""}`),
  myRoad: () => request<MyRoadData>("/api/my/road"),
  myLapsed: (rep?: string | null) => request<MyLapsedData>(`/api/my/lapsed${rep ? `?rep=${encodeURIComponent(rep)}` : ""}`),
  checkOutlet: (shop: string, status: "active" | "closed" | "clear", rep?: string | null) =>
    request<{ ok: boolean }>(`/api/my/lapsed/${encodeURIComponent(shop)}`, json({ status, rep: rep ?? undefined })),
  myUnvisited: (period: "day" | "week" | "month") => request<MyUnvisitedData>(`/api/my/unvisited?period=${period}`),
  myChannelOutlets: (name: string, period: "day" | "week" | "month", region: string | null) => request<MyChannelOutlets>(`/api/my/customers/channel?name=${encodeURIComponent(name)}&period=${period}${region ? `&region=${encodeURIComponent(region)}` : ""}`),
  myCustomers: (period: "day" | "week" | "month", region: string | null) => request<MyCustomersData>(`/api/my/customers?period=${period}${region ? `&region=${encodeURIComponent(region)}` : ""}`),
  lppc: (p: { day?: string | null; region?: string | null; subregion?: string | null }) => {
    const q = new URLSearchParams();
    if (p.day) q.set("day", p.day);
    if (p.region) q.set("region", p.region);
    if (p.subregion) q.set("subregion", p.subregion);
    return request<LppcData>(`/api/lppc?${q}`);
  },
  dashboard: (p: { day?: string | null; region?: string | null; subregion?: string | null }) => {
    const q = new URLSearchParams();
    if (p.day) q.set("day", p.day);
    if (p.region) q.set("region", p.region);
    if (p.subregion) q.set("subregion", p.subregion);
    return request<Dashboard>(`/api/dashboard?${q}`);
  },
  schedule: (day: string) => request<{ day: string; lead: number; checkpoints: ScheduleItem[] }>(`/api/schedule?day=${day}`),
  uploads: () => request<{ id: number; kind: string | null; filename: string; uploaded_at: string; data_date: string | null; pulled_at: string | null; rows: number | null; status: string; message: string | null }[]>(`/api/uploads?limit=60`),
  upload: (files: File[], pulledAt?: string) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files[]", f));
    if (pulledAt) fd.append("pulled_at", pulledAt);
    return request<{ results: UploadResult[] }>(`/api/uploads`, { method: "POST", body: fd });
  },
  targets: () => request<{ month: string; subregion: string; reps: number; value: number }[]>(`/api/targets`),
  sources: () => request<{ kind: string; label: string; mode: string }[]>(`/api/sources`),
  createIssue: (body: Partial<Issue>) => request<{ id: number }>(`/api/issues`, json(body)),
  updateIssue: (id: number, body: Partial<Issue>) => request<{ ok: boolean }>(`/api/issues/${id}`, json(body, "PUT")),
  saveSettings: (body: Partial<Settings>) => request<Settings>(`/api/settings`, json(body, "PUT")),
  login: (email: string, password: string) => request<{ token: string; user: User }>(`/api/login`, json({ email, password })),
  me: () => request<User>(`/api/me`),
  logout: () => request<{ ok: boolean }>(`/api/logout`, { method: "POST" }),
  changePassword: (current: string, password: string) => request<{ ok: boolean }>(`/api/me/password`, json({ current, password }, "PUT")),
  reps: () => request<{ day: string | null; reps: { key: string; rep: string; sfa_region: string; assigned: string | null; subregion: string; region: string; last_active?: string | null; left_on?: string | null; left_note?: string | null; on_leave?: string | null }[]; subregions: { subregion: string; region: string }[]; assignments: Record<string, string> }>(`/api/reps`),
  actions: (day?: string | null) => request<{ day: string; regions: { region: string; subregions: string[]; as_of_label: string; actions: Record<string, ActionArea> }[] }>(`/api/actions${day ? `?day=${day}` : ""}`),
  dismissAction: (rep_key: string, day: string) => request<{ ok: boolean }>(`/api/actions/dismiss`, json({ rep_key, day })),
  coaching: (day: string) => request<CoachingAnswer[]>(`/api/coaching?day=${day}`),
  coachingLog: (day: string, days = 6) => request<CoachingLog>(`/api/coaching/log?day=${day}&days=${days}`),
  questionBank: () => request<QuestionKind[]>("/api/coaching/questions"),
  repStatus: () => request<RepStatus>(`/api/rep-status`),
  saveLeave: (body: { rep_key: string; rep: string; category: string; from: string; to: string; note?: string }) => request<{ ok: boolean }>(`/api/rep-status/leave`, json(body)),
  deleteLeave: (id: string) => request<{ ok: boolean }>(`/api/rep-status/leave/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveExit: (body: { rep_key: string; rep: string; left_on: string; note?: string }) => request<{ ok: boolean }>(`/api/rep-status/exit`, json(body)),
  deleteExit: (repKey: string) => request<{ ok: boolean }>(`/api/rep-status/exit/${encodeURIComponent(repKey)}`, { method: "DELETE" }),
  saveCoaching: (body: { day: string; rep_key: string; question: string; answer: string }) => request<{ ok: boolean }>(`/api/coaching`, json(body, "PUT")),
  users: () => request<{ users: User[]; roles: Record<string, string>; regions: Record<string, string[]> }>(`/api/users`),
  createUser: (body: Partial<User> & { password?: string }) => request<User & { temp_password: string | null }>(`/api/users`, json(body)),
  importUsers: (rows: ImportUserRow[], dryRun: boolean) => request<ImportUsersResult>(`/api/users/import`, json({ rows, dry_run: dryRun })),
  resetPassword: (id: number) => request<{ user: User; temp_password: string }>(`/api/users/${id}/reset-password`, { method: "POST" }),
  requestPasswordReset: (email: string) => request<{ ok: boolean }>(`/api/password-reset-requests`, json({ email })),
  resetRequests: () => request<{ requests: { id: number; user_id: number; name: string; email: string; role_label: string; requested_at: string }[] }>(`/api/password-reset-requests`),
  dismissResetRequest: (id: number) => request<{ ok: boolean }>(`/api/password-reset-requests/${id}/dismiss`, { method: "POST" }),
  updateUser: (id: number, body: Partial<User> & { password?: string }) => request<User>(`/api/users/${id}`, json(body, "PUT")),
  sfaStatus: () => request<{ window: string; every: number; next: string | null; last: SfaRun | null; runs: SfaRun[] }>("/api/sfa/status"),
  sfaSyncNow: () => request<{ ok: boolean; message: string }>("/api/sfa/sync", { method: "POST" }),
  deleteUser: (id: number) => request<{ ok: boolean }>(`/api/users/${id}`, { method: "DELETE" }),
};
