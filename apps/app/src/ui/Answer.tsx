import type { ReactNode } from "react";
import { Icon } from "./Icon";

export type AnswerLevel = "ok" | "caution" | "bad" | "info";
const ICON = { ok: "circle-check", caution: "diamond-alert", bad: "triangle-alert", info: "info" } as const;

/** La réponse de l'écran, en gros, en haut : icône + phrase, une ligne de précision, et au plus une action. « ok » seulement si c'est vraiment vérifié. */
export function Answer(p: { level: AnswerLevel; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`answer ${p.level}`} role="status">
      <Icon name={ICON[p.level]} size={24} />
      <b>{p.title}</b>
      {p.children && <span>{p.children}</span>}
      {p.action && <div className="answer-act">{p.action}</div>}
    </div>
  );
}
