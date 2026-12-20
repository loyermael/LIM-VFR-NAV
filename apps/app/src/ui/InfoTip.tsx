import { useId, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/** Phrase courte + ⓘ : l'explication ne s'affiche qu'au toucher (bouton de 44 px). Rien d'important pour la sécurité ne doit être SEULEMENT ici. */
export function InfoTip(p: { label: ReactNode; more: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="tiprow">
      <span>{p.label}</span>
      <button type="button" className="tipbtn" aria-label={p.more} title={p.more} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><Icon name="info" size={20} /></button>
      {open && <div className="tip" id={id}>{p.children}</div>}
    </div>
  );
}
