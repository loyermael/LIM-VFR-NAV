import type { ReactNode } from "react";
import { Icon, type IconName } from "./ui/Icon";

/** Groupe de réglages : un titre, puis des lignes dans un même cadre. */
export function SetGroup(p: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h3>{p.title}</h3>
      <div className="set-card">{p.children}</div>
    </section>
  );
}

export interface SetOption<V> { readonly value: V; readonly label: string; readonly icon?: IconName }

/** Une ligne : le nom à gauche (dessus sur téléphone), les choix à parts égales, tous alignés sur la même colonne. */
export function SetRow<V extends string | number | boolean>(p: { name: string; help?: string; value: V | null; options: readonly SetOption<V>[]; onPick: (v: V) => void }) {
  return (
    <div className="set-row" role="group" aria-label={p.name}>
      <div className="set-name"><b>{p.name}</b>{p.help && <span className="muted">{p.help}</span>}</div>
      <div className="set-opts">
        {p.options.map((o) => (
          <button key={String(o.value)} aria-pressed={p.value === o.value} onClick={() => { if (p.value !== o.value) p.onPick(o.value); }}>
            {o.icon && <Icon name={o.icon} size={20} />}{o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
