import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  type CostDraft,
  CostEditorFields,
} from "@/features/costs/cost-dialogs";
import { parseAmount, validCost } from "@/features/costs/cost-model";
import { receiptCopy } from "@/features/receipts/receipt-copy";
import { today } from "@/features/tasks/task-model";
import { useDemo } from "@/lib/demo-store";
import { useLocale } from "@/lib/i18n";
import { tx } from "./demo-types";
export function DemoReceipt({
  projectId,
  close,
}: {
  projectId: string;
  close: () => void;
}) {
  const { locale } = useLocale(),
    c = receiptCopy[locale],
    demo = useDemo();
  const receiptId = `demo-receipt-${projectId}`;
  const linked = demo.costs.find((row) => row.receiptId === receiptId);
  const [review, setReview] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const [mobileTab, setMobileTab] = useState("details");
  const [error, setError] = useState(false);
  const [draft, setDraft] = useState<CostDraft>({
    description:
      locale === "fr" ? "Peinture et fournitures" : "Paint and supplies",
    category: "materials",
    amount: "100.00",
    date: today(),
    notes: "Atelier Fournitures · DEMO-001",
  });
  function cancel() {
    if (review && !linked && !window.confirm(c.discard)) return;
    close();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        title={c.title}
        closeLabel={c.cancel}
        description={
          locale === "fr"
            ? "Justificatif fictif. Aucun import ni appel IA. Réinitialisé au rechargement."
            : "Fictional receipt. No upload or AI call. Resets on reload."
        }
        className="receipt-dialog"
      >
        <p>{c.privacy}</p>
        {linked ? (
          <>
            <p>{linked.voided ? c.voided : c.saved}</p>
            <Link to={`/projects/${projectId}?tab=budget`} onClick={close}>
              {c.viewCost}
            </Link>
          </>
        ) : !review ? (
          <>
            <p>{c.hint}</p>
            <Button onClick={() => setReview(true)}>{c.analyze}</Button>
            <Button
              variant="outline"
              onClick={() => {
                setDraft({
                  description: "",
                  category: "other",
                  amount: "",
                  date: "",
                  notes: "",
                });
                setReview(true);
              }}
            >
              {c.manual}
            </Button>
          </>
        ) : (
          <>
            <div className="receipt-mobile-tabs">
              <Button variant="outline" onClick={() => setMobileTab("source")}>
                {c.source}
              </Button>
              <Button variant="outline" onClick={() => setMobileTab("details")}>
                {c.details}
              </Button>
            </div>
            <div className={`receipt-review receipt-show-${mobileTab}`}>
              <div className="receipt-source receipt-demo-source">
                <h3>Atelier Fournitures</h3>
                <p>DEMO-001 · {today()}</p>
                <p>
                  {locale === "fr"
                    ? "Peinture et fournitures"
                    : "Paint and supplies"}
                </p>
                <hr />
                <p>Net EUR 100.00</p>
                <p>Tax EUR 21.00</p>
                <strong>Total EUR 121.00</strong>
                <p>
                  {locale === "fr"
                    ? "Exemple fictif — sans valeur comptable"
                    : "Fictional example — no accounting value"}
                </p>
              </div>
              <form
                className="receipt-fields"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = {
                    description: draft.description,
                    category: draft.category,
                    amount_cents: parseAmount(draft.amount) ?? -1,
                    incurred_on: draft.date,
                    notes: draft.notes,
                  };
                  if (!confirmed || !validCost(input)) {
                    setError(true);
                    return;
                  }
                  demo.saveCost(
                    {
                      id: crypto.randomUUID(),
                      projectId,
                      receiptId,
                      description: tx(draft.description, draft.description),
                      category: draft.category,
                      amountCents: input.amount_cents,
                      date: draft.date,
                      notes: tx(draft.notes, draft.notes),
                      voided: false,
                    },
                    true,
                  );
                  setReview(false);
                }}
              >
                <fieldset className="project-fields">
                  <CostEditorFields
                    draft={draft}
                    error={error ? "invalid" : null}
                    field={(key, value) => {
                      setDraft((old) => ({ ...old, [key]: value }));
                      setConfirmed(false);
                    }}
                  />
                </fieldset>
                <label className="receipt-confirm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {c.confirm}
                </label>
                {error && <p role="alert">{c.invalid}</p>}
                <Button type="submit" disabled={!confirmed}>
                  {c.save}
                </Button>
              </form>
            </div>
          </>
        )}
        <div className="dialog-actions">
          <Button variant="outline" onClick={cancel}>
            {c.cancel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
