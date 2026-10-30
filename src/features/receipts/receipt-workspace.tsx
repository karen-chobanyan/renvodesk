import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-provider";
import {
  type CostDraft,
  CostEditorFields,
  costDraft,
} from "@/features/costs/cost-dialogs";
import {
  type CostInput,
  parseAmount,
  validCost,
} from "@/features/costs/cost-model";
import type { Cost } from "@/features/costs/cost-service";
import { fileMime, validateFile } from "@/features/files/file-model";
import {
  confirmUpload,
  downloadFile,
  type ProjectFile,
  previewUrl,
  reserveFile,
  uploadFile,
} from "@/features/files/file-service";
import { MediaCapture } from "@/features/files/media-capture";
import { useLocale } from "@/lib/i18n";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import {
  type ReceiptExtraction,
  receiptAmount,
  receiptBlocked,
  receiptMimes,
} from "../../../apps/api/src/receipt-contract";
import { receiptCopy } from "./receipt-copy";
import {
  attachReceipt,
  duplicateCosts,
  type ReceiptLink,
  readReceiptJob,
  receiptBase,
  receiptFiles,
  receiptLinks,
  receiptRequest,
  receiptStatus,
  restrictReceipt,
  saveReceiptCost,
} from "./receipt-service";

const PdfPreview = lazy(() => import("@/features/files/pdf-preview"));
const ImagePreview = lazy(() => import("@/features/files/image-preview"));
const ReceiptContext = createContext<{
  open: (file?: ProjectFile) => void;
  links: ReceiptLink[];
} | null>(null);
export const useReceipts = () => useContext(ReceiptContext);
export function ReceiptWorkspace({
  org,
  project,
  owner,
  onChanged,
  children,
}: {
  org: string;
  project: string;
  owner: boolean;
  onChanged: () => void;
  children: ReactNode;
}) {
  const { session } = useAuth(),
    client = useQueryClient();
  const [selection, setSelection] = useState<{
    file?: ProjectFile;
    key: string;
  } | null>(null);
  const links = useQuery({
    queryKey: [
      "workspace",
      session?.user.id,
      org,
      "receipts",
      project,
      "links",
    ],
    queryFn: () => receiptLinks(org, project),
    enabled: owner,
    retry: false,
  });
  function changed() {
    void client.invalidateQueries({
      queryKey: ["workspace", session?.user.id, org],
    });
    onChanged();
  }
  return (
    <ReceiptContext.Provider
      value={
        owner
          ? {
              open: (file) => setSelection({ file, key: crypto.randomUUID() }),
              links: links.data ?? [],
            }
          : null
      }
    >
      {children}
      {owner && selection && (
        <ReceiptFlow
          key={selection.key}
          org={org}
          project={project}
          initialFile={selection.file}
          close={() => setSelection(null)}
          changed={changed}
        />
      )}
    </ReceiptContext.Provider>
  );
}
function ReceiptFlow({
  org,
  project,
  initialFile,
  close,
  changed,
}: {
  org: string;
  project: string;
  initialFile?: ProjectFile;
  close: () => void;
  changed: () => void;
}) {
  const { locale } = useLocale(),
    c = receiptCopy[locale],
    navigate = useNavigate();
  const { session } = useAuth();
  const [linkedVoided, setLinkedVoided] = useState(false);
  const [discovered, setDiscovered] = useState(false);
  const [file, setFile] = useState(initialFile ?? null),
    [selected, setSelected] = useState<File | null>(null),
    [capture, setCapture] = useState(false);
  const [uploadId, setUploadId] = useState(() => crypto.randomUUID()),
    [percent, setPercent] = useState(0);
  const [files, setFiles] = useState<ProjectFile[]>([]),
    [more, setMore] = useState(true),
    [offset, setOffset] = useState(0),
    [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [job, setJob] = useState<string | null>(null);
  const [analysisId, setAnalysisId] = useState<string | null>(null),
    [extraction, setExtraction] = useState<ReceiptExtraction | null>(null);
  const [draft, setDraft] = useState<CostDraft>(() => costDraft(null, "")),
    [confirmed, setConfirmed] = useState(false),
    [checked, setChecked] = useState(false);
  const [duplicateReason, setDuplicateReason] = useState("");
  const [duplicates, setDuplicates] = useState<Cost[]>([]),
    [duplicateState, setDuplicateState] = useState<
      "idle" | "checked" | "unavailable"
    >("idle");
  const [saved, setSaved] = useState<Cost | null>(null),
    [linked, setLinked] = useState<string | null>(null),
    [preview, setPreview] = useState(""),
    [mobileTab, setMobileTab] = useState("details");
  const [requestId] = useState(() => crypto.randomUUID()),
    [costId] = useState(() => crypto.randomUUID()),
    [unknownSave, setUnknownSave] = useState(false);
  const request = useRef<string | null>(null),
    transfer = useRef<AbortController | null>(null),
    pending = useRef<{
      input: CostInput;
      analysis: string | null;
      duplicate: string;
      reason: string;
    } | null>(null);
  const [returnFocus] = useState(() => document.activeElement);
  const ai = useQuery({
    queryKey: ["workspace", session?.user.id, org, "receipt-ai"],
    enabled: import.meta.env.VITE_AI_RECEIPTS_ENABLED === "true",
    queryFn: () =>
      receiptRequest<{
        configured: boolean;
        enabled: boolean;
        remaining: number;
      }>(`organizations/${org}/receipt-ai-status`),
    retry: false,
  });
  const unaccepted = ready && !saved && !linked;
  useUnsavedChangesGuard(unaccepted || busy, c.discard);
  useEffect(() => () => transfer.current?.abort(), []);
  function cancel() {
    if (busy) return;
    if (unaccepted && !window.confirm(c.discard)) return;
    close();
  }
  const acceptResult = useCallback((result: ReceiptExtraction, id: string) => {
    const amount = receiptAmount(result);
    setExtraction(result);
    setAnalysisId(id);
    setReady(true);
    setConfirmed(false);
    setChecked(false);
    setDuplicateState("idle");
    setDraft({
      description: result.description ?? "",
      category: result.category ?? "other",
      amount:
        amount.cents === null
          ? ""
          : `${Math.floor(amount.cents / 100)}.${String(amount.cents % 100).padStart(2, "0")}`,
      date: result.date ?? "",
      notes: [result.supplier, result.reference].filter(Boolean).join(" · "),
    });
  }, []);
  useEffect(() => {
    if (file?.visibility !== "owners") return;
    let active = true;
    setDiscovered(false);
    void receiptStatus(org, project, file.id)
      .then((r) => {
        if (!active) return;
        if (r.costId) {
          setLinked(r.costId);
          setLinkedVoided(r.costVoided);
        } else if (r.analysisId) setJob(r.analysisId);
      })
      .catch(() => {
        if (active) setError(c.failed);
      })
      .finally(() => {
        if (active) setDiscovered(true);
      });
    return () => {
      active = false;
    };
  }, [file, org, project, c.failed]);
  useEffect(() => {
    if (!job) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    const start = Date.now();
    async function poll() {
      try {
        const r = await readReceiptJob(org, project, job ?? "");
        if (!active) return;
        if (r.status === "ready" && r.result) {
          acceptResult(r.result, r.id);
          setJob(null);
          return;
        }
        if (r.status === "failed" || r.status === "purged") {
          if (r.failureReason === "duplicate_receipt") {
            setError(c.exactDuplicate);
            setReady(true);
            const matches = await duplicateCosts(
              org,
              0,
              "1900-01-01",
              file?.id ?? "",
            );
            if (!active) return;
            setDuplicates(matches);
            setDuplicateState("checked");
          } else setError(r.status === "purged" ? c.expired : c.failed);
          setJob(null);
          request.current = null;
          return;
        }
        if (Date.now() - start > 240000) {
          setError(c.failed);
          setJob(null);
          return;
        }
        timer = setTimeout(
          () => void poll(),
          Date.now() - start > 30000 ? 5000 : 2000,
        );
      } catch {
        if (active) {
          setError(c.failed);
          setJob(null);
        }
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    job,
    org,
    project,
    c.failed,
    c.expired,
    c.exactDuplicate,
    file?.id,
    acceptResult,
  ]);
  useEffect(() => {
    if (file?.visibility !== "owners") return;
    let active = true;
    setPreview("");
    void previewUrl(file)
      .then((url) => {
        if (active) setPreview(url);
      })
      .catch(() => {});
    const timer = setTimeout(() => setPreview(""), 295000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [file]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(c.failed);
    } finally {
      setBusy(false);
    }
  }
  function pick(value: File | null) {
    if (!value) return;
    if (
      validateFile(value) ||
      !receiptMimes.includes(
        (value.type || fileMime(value.name)) as (typeof receiptMimes)[number],
      )
    ) {
      setError(c.hint);
      return;
    }
    setSelected(value);
    setUploadId(crypto.randomUUID());
    setPercent(0);
    setError("");
    setCapture(false);
  }
  async function loadFiles() {
    await run(async () => {
      const rows = await receiptFiles(org, project, offset);
      setFiles((old) => [...old, ...rows]);
      setOffset(offset + rows.length);
      setMore(rows.length === 20);
      setPicker(true);
    });
  }
  async function upload() {
    if (!selected) return;
    await run(async () => {
      const f = await reserveFile(org, project, uploadId, selected, "owners");
      transfer.current = new AbortController();
      if (f.state === "ready") setFile(f);
      else {
        try {
          setFile(await confirmUpload(f));
        } catch {
          await uploadFile(f, selected, setPercent, transfer.current.signal);
          setFile({ ...f, state: "ready" });
        }
      }
      setSelected(null);
      changed();
    });
  }
  async function analyze() {
    if (!file) return;
    if (ready && !window.confirm(c.discard)) return;
    await run(async () => {
      request.current ??= crypto.randomUUID();
      const r = await receiptRequest<{ analysisId: string }>(
        `${receiptBase(org, project)}/files/${file.id}/receipt-analysis`,
        { requestId: request.current },
      );
      setReady(false);
      setJob(r.analysisId);
      void ai.refetch();
    });
  }
  const input: CostInput = {
    description: draft.description.trim(),
    category: draft.category,
    amount_cents: parseAmount(draft.amount) ?? -1,
    incurred_on: draft.date,
    notes: draft.notes.trim(),
  };
  async function checkDuplicates() {
    if (!file || !validCost(input)) {
      setError(c.invalid);
      return;
    }
    setBusy(true);
    setChecked(false);
    try {
      setDuplicates(
        await duplicateCosts(
          org,
          input.amount_cents,
          input.incurred_on,
          file.id,
        ),
      );
      setDuplicateState("checked");
    } catch {
      setDuplicateState("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!file) return;
    if (
      !pending.current &&
      (!validCost(input) ||
        !confirmed ||
        !checked ||
        duplicateState === "idle" ||
        (duplicates.length > 0 && !duplicateReason.trim()))
    ) {
      setError(c.invalid);
      return;
    }
    await run(async () => {
      if (!pending.current) {
        try {
          const latest = await duplicateCosts(
            org,
            input.amount_cents,
            input.incurred_on,
            file.id,
          );
          const known = new Set(duplicates.map((row) => row.id));
          if (latest.some((row) => !known.has(row.id))) {
            setDuplicates(latest);
            setDuplicateState("checked");
            setChecked(false);
            return;
          }
        } catch {
          if (duplicateState !== "unavailable") {
            setDuplicateState("unavailable");
            setChecked(false);
            return;
          }
        }
        pending.current = {
          input,
          analysis: analysisId,
          duplicate: duplicateState,
          reason: duplicateReason.trim(),
        };
      }
      setUnknownSave(true);
      const p = pending.current;
      if (!p) return;
      const result = await saveReceiptCost(
        org,
        project,
        file.id,
        requestId,
        costId,
        p.input,
        p.analysis,
        p.duplicate,
        p.reason,
      ).catch((error: unknown) => {
        // A returned SQL rejection rolled back the transaction. Only transport
        // uncertainty freezes the original request for replay.
        const code =
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "";
        if (["22023", "23514", "23503", "40001", "42501"].includes(code)) {
          pending.current = null;
          setUnknownSave(false);
        }
        throw error;
      });
      setSaved(result);
      setUnknownSave(false);
      setReady(false);
      changed();
    });
  }
  function field(key: keyof CostDraft, value: string) {
    setDraft((old) => ({ ...old, [key]: value }));
    setConfirmed(false);
    setChecked(false);
    setDuplicateState("idle");
  }
  const blocked = extraction && receiptBlocked(extraction),
    amount = extraction && receiptAmount(extraction);
  const costHref = (id: string) =>
    `/workspace/${org}/projects/${project}?tab=budget&cost=${id}`;
  if (capture)
    return (
      <MediaCapture
        kind="photo"
        close={() => setCapture(false)}
        select={pick}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        title={c.title}
        description={c.privacy}
        closeLabel={c.cancel}
        className="receipt-dialog"
        onCloseAutoFocus={(e) => {
          if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
            e.preventDefault();
            returnFocus.focus();
          }
        }}
      >
        {!file && (
          <>
            <p className="helper-text">{c.hint}</p>
            <div className="dialog-actions">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setCapture(true)}
              >
                {c.photo}
              </Button>
              <label className="button button-outline">
                {c.upload}
                <input
                  type="file"
                  aria-label={c.upload}
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  disabled={busy}
                  onChange={(e) => pick(e.target.files?.[0] ?? null)}
                />
              </label>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void loadFiles()}
              >
                {c.choose}
              </Button>
            </div>
            {selected && (
              <div>
                <p>{selected.name}</p>
                <Button disabled={busy} onClick={() => void upload()}>
                  {busy ? `${percent}%` : c.uploadAction}
                </Button>
              </div>
            )}
            {picker && (
              <ul className="receipt-picker">
                {files.map((f) => (
                  <li key={f.id}>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setFile(f)}
                    >
                      {f.original_name}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {picker && more && (
              <Button disabled={busy} onClick={() => void loadFiles()}>
                {c.more}
              </Button>
            )}
          </>
        )}
        {file && file.visibility !== "owners" && (
          <>
            <p>{c.restrict}</p>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setFile(await restrictReceipt(org, project, file.id));
                  changed();
                })
              }
            >
              {c.restrictAction}
            </Button>
          </>
        )}
        {file && file.visibility === "owners" && (
          <>
            <p>
              <strong>{file.original_name}</strong> · {c.owners}
            </p>
            {saved || linked ? (
              <div role="status">
                <p>{saved?.voided || linkedVoided ? c.voided : c.saved}</p>
                {saved && pending.current && saved.id !== costId && (
                  <>
                    <p>{c.competing}</p>
                    <details>
                      <summary>{c.unsaved}</summary>
                      <p>
                        {draft.description} · {draft.amount} EUR · {draft.date}
                      </p>
                      <p>{draft.notes}</p>
                    </details>
                  </>
                )}
                <Button
                  onClick={() => {
                    navigate(costHref(saved?.id ?? linked ?? ""));
                    close();
                  }}
                >
                  {c.viewCost}
                </Button>
              </div>
            ) : (
              <>
                {!ready && !job && (
                  <>
                    <p>{c.disclosure}</p>
                    {ai.data?.configured && ai.data.enabled ? (
                      <>
                        <p>
                          {c.remaining}: {ai.data.remaining}
                        </p>
                        <Button
                          disabled={
                            busy || !discovered || ai.data.remaining === 0
                          }
                          onClick={() => void analyze()}
                        >
                          {c.analyze}
                        </Button>
                      </>
                    ) : (
                      <p>{c.disabled}</p>
                    )}
                    <Button
                      variant="outline"
                      disabled={busy || !discovered}
                      onClick={() => {
                        setReady(true);
                        setExtraction(null);
                        setAnalysisId(null);
                      }}
                    >
                      {c.manual}
                    </Button>
                  </>
                )}
                {job && <p role="status">{c.running}</p>}
                {ready && (
                  <>
                    <div className="receipt-mobile-tabs">
                      <Button
                        variant="outline"
                        onClick={() => setMobileTab("source")}
                      >
                        {c.source}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setMobileTab("details")}
                      >
                        {c.details}
                      </Button>
                    </div>
                    <div className={`receipt-review receipt-show-${mobileTab}`}>
                      <div className="receipt-source">
                        <Suspense fallback={<p>{c.loading}</p>}>
                          {preview ? (
                            file.mime_type === "application/pdf" ? (
                              <PdfPreview
                                url={preview}
                                title={file.original_name}
                                onDownload={() => void downloadFile(file)}
                                downloading={false}
                                downloadError={false}
                              />
                            ) : (
                              <ImagePreview
                                url={preview}
                                title={file.original_name}
                                onDownload={() => void downloadFile(file)}
                                downloading={false}
                                downloadError={false}
                                onError={() => setPreview("")}
                              />
                            )
                          ) : (
                            <Button
                              onClick={() =>
                                void run(async () =>
                                  setPreview(await previewUrl(file)),
                                )
                              }
                            >
                              {c.refreshPreview}
                            </Button>
                          )}
                        </Suspense>
                      </div>
                      <form
                        className="receipt-fields"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void save();
                        }}
                      >
                        {blocked ? (
                          <p role="alert">{c.unsupported}</p>
                        ) : (
                          <>
                            <fieldset
                              disabled={busy || unknownSave}
                              className="project-fields"
                            >
                              <CostEditorFields
                                draft={draft}
                                error={error ? "invalid" : null}
                                field={field}
                              />
                            </fieldset>
                            <p className="helper-text">{c.net}</p>
                            {amount?.derived && <p>{c.derived}</p>}
                            {amount?.mismatch && (
                              <p role="alert">{c.mismatch}</p>
                            )}
                            {extraction && (
                              <>
                                <p>
                                  {c.gross}: {extraction.gross ?? c.missing} ·{" "}
                                  {c.tax}: {extraction.tax ?? c.missing}
                                </p>
                                <details>
                                  <summary>{c.evidence}</summary>
                                  {extraction.evidence.map((e) => (
                                    <p key={`${e.field}-${e.text}-${e.page}`}>
                                      {e.field}: {e.text}{" "}
                                      {e.page ? `(p. ${e.page})` : ""}
                                    </p>
                                  ))}
                                  {extraction.warnings.map((w) => (
                                    <p key={w}>{w}</p>
                                  ))}
                                </details>
                              </>
                            )}
                            <label className="receipt-confirm">
                              <input
                                type="checkbox"
                                checked={confirmed}
                                disabled={busy || unknownSave}
                                onChange={(e) => setConfirmed(e.target.checked)}
                              />
                              {c.confirm}
                            </label>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={busy || unknownSave}
                              onClick={() => void checkDuplicates()}
                            >
                              {c.duplicates}
                            </Button>
                            {duplicateState !== "idle" && (
                              <>
                                <p>
                                  {duplicateState === "unavailable"
                                    ? c.unavailable
                                    : duplicates.length
                                      ? c.duplicateHint
                                      : c.noDuplicates}
                                </p>
                                {duplicates.length > 20 && (
                                  <p>{c.moreCandidates}</p>
                                )}
                                {duplicates.slice(0, 20).map((d) => (
                                  <div key={d.id} className="receipt-candidate">
                                    <Link
                                      to={`/workspace/${org}/projects/${d.project_id}?tab=budget&cost=${d.id}`}
                                    >
                                      {d.description} · {d.incurred_on}
                                    </Link>
                                    {d.project_id === project && !d.voided && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        disabled={busy || unknownSave}
                                        onClick={() => {
                                          if (window.confirm(c.attachConfirm))
                                            void run(async () => {
                                              setSaved(
                                                await attachReceipt(
                                                  org,
                                                  project,
                                                  file.id,
                                                  crypto.randomUUID(),
                                                  d.id,
                                                  d.revision,
                                                ),
                                              );
                                              setReady(false);
                                              changed();
                                            });
                                        }}
                                      >
                                        {c.attach}
                                      </Button>
                                    )}
                                  </div>
                                ))}
                                {duplicates.length > 0 && (
                                  <label className="field">
                                    <span>{c.duplicateReason}</span>
                                    <input
                                      value={duplicateReason}
                                      maxLength={500}
                                      disabled={busy || unknownSave}
                                      onChange={(e) => {
                                        setDuplicateReason(e.target.value);
                                        setChecked(false);
                                      }}
                                    />
                                  </label>
                                )}
                                <label className="receipt-confirm">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={busy || unknownSave}
                                    onChange={(e) =>
                                      setChecked(e.target.checked)
                                    }
                                  />
                                  {c.checked}
                                </label>
                              </>
                            )}
                            <Button
                              type="submit"
                              disabled={
                                busy ||
                                (!unknownSave &&
                                  (!confirmed ||
                                    !checked ||
                                    !validCost(input) ||
                                    (duplicates.length > 0 &&
                                      !duplicateReason.trim())))
                              }
                            >
                              {busy
                                ? c.loading
                                : unknownSave
                                  ? c.retry
                                  : c.save}
                            </Button>
                          </>
                        )}
                      </form>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {error && ready && !busy && !unknownSave && (
          <Button
            variant="outline"
            onClick={() => {
              setExtraction(null);
              setAnalysisId(null);
              setConfirmed(false);
              setChecked(false);
              setError("");
            }}
          >
            {c.manual}
          </Button>
        )}
        <div className="dialog-actions">
          <Button variant="outline" disabled={busy} onClick={cancel}>
            {c.cancel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
