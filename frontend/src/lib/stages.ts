// The only place stage keys, labels, order, colour tokens and icons live
// (spec §8, §9). Stored keys never change; labels are themed by default and
// plain when the workspace setting stage_label_mode is "plain".
import { CircleSlash, Flame, Sparkle, type LucideIcon } from "lucide-react";
import type { StageKey, StageLabelMode } from "./types";

export interface Stage {
  key: StageKey;
  themed: string;
  plain: string;
  /** CSS colour tokens from styles/tokens.css. */
  dot: string;
  bg: string;
  fg: string;
  icon: LucideIcon;
  /** Fill opacity of the icon: Flame outline (0), Flame (0.35), Flame filled (1). */
  iconFill: number;
  /** Heat bar segments filled; lost is 0 with a dashed outline. */
  heat: 0 | 1 | 2 | 3 | 4;
  /** Lost shows a dashed border on pills and the heat bar. */
  dashed: boolean;
}

const token = (key: StageKey, part: "dot" | "bg" | "fg") => `var(--stage-${key}-${part})`;

function stage(key: StageKey, themed: string, plain: string, icon: LucideIcon, iconFill: number, heat: Stage["heat"]): Stage {
  return { key, themed, plain, dot: token(key, "dot"), bg: token(key, "bg"), fg: token(key, "fg"), icon, iconFill, heat, dashed: key === "lost" };
}

export const STAGES: readonly Stage[] = [
  stage("new", "Spark", "New", Sparkle, 0, 1),
  stage("contacted", "Warming", "Contacted", Flame, 0, 2),
  stage("qualified", "Catching", "Qualified", Flame, 0.35, 3),
  stage("won", "Ablaze", "Won", Flame, 1, 4),
  stage("lost", "Ash", "Lost", CircleSlash, 0, 0),
] as const;

export const STAGE_KEYS: readonly StageKey[] = STAGES.map((s) => s.key);
export const OPEN_STAGES: readonly StageKey[] = ["new", "contacted", "qualified"];

export function getStage(key: StageKey | string): Stage {
  return STAGES.find((s) => s.key === key) ?? STAGES[0];
}

export function isStageKey(value: unknown): value is StageKey {
  return typeof value === "string" && (STAGE_KEYS as readonly string[]).includes(value);
}

export function stageLabel(key: StageKey | string, mode: StageLabelMode = "themed"): string {
  const s = getStage(key);
  return mode === "plain" ? s.plain : s.themed;
}

/** Tooltips always show both names: "Spark · New". */
export function stageTooltip(key: StageKey | string): string {
  const s = getStage(key);
  return `${s.themed} · ${s.plain}`;
}
