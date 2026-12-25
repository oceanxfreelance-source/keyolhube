"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import type { ImportPreview } from "@/modules/hr/import";

type Props = {
  base: string;
  preview: (fd: FormData) => Promise<{ ok: true; preview: ImportPreview } | { ok: false; message: string }>;
  commit: (fd: FormData) => Promise<{ ok: boolean; message: string }>;
};

export function ImportForm({ base, preview, commit }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fd = () => { const f = new FormData(); f.set("file", file!); return f; };
  const check = (f: File | null) => {
    setFile(f); setResult(null); setError(null); setDone(null);
    if (!f) return;
    const data = new FormData(); data.set("file", f);
    start(async () => { const r = await preview(data); if (r.ok) setResult(r.preview); else setError(r.message); });
  };
  const ok = result && result.issues.length === 0 && result.missingColumns.length === 0;

  if (done) return (
    <div className="card p-6 text-center space-y-3">
      <CheckCircle2 className="mx-auto text-success" size={36} />
      <p className="text-[15px] font-medium">{done}</p>
      <div className="flex justify-center gap-2"><Link className="btn btn-primary" href={`${base}/employees`}>See employees</Link><button className="btn" onClick={() => check(null)}>Import another file</button></div>
    </div>
  );

  return (
    <div className="space-y-5">
      <label className={`card p-6 flex flex-col items-center gap-2 text-center cursor-pointer border-dashed border-2 hover:border-brand ${pending ? "opacity-60" : ""}`}>
        <FileSpreadsheet size={28} className="text-brand" />
        <span className="font-medium">{file ? file.name : "Choose your Excel or CSV file"}</span>
        <span className="text-[12.5px] text-ink-3">{pending ? "Checking…" : "Nothing is saved until you press Import."}</span>
        <input type="file" className="sr-only" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => check(e.target.files?.[0] ?? null)} />
      </label>

      {error && <div className="rounded-[10px] px-4 py-3 text-[13px] border border-current/15 bg-danger-soft text-danger flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{error}</div>}

      {result && <>
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="card p-4"><div className="text-[12.5px] text-ink-2">Employees in file</div><div className="text-[24px] font-semibold num">{result.rows.length}</div></div>
          <div className="card p-4"><div className="text-[12.5px] text-ink-2">Ready</div><div className="text-[24px] font-semibold num text-success">{result.rows.filter((r) => r.ok).length}</div></div>
          <div className="card p-4"><div className="text-[12.5px] text-ink-2">Problems to fix</div><div className={`text-[24px] font-semibold num ${result.issues.length ? "text-danger" : ""}`}>{result.issues.length + result.missingColumns.length}</div></div>
        </div>
        {result.missingColumns.length > 0 && <div className="rounded-[10px] px-4 py-3 text-[13px] border border-current/15 bg-danger-soft text-danger">Missing required column{result.missingColumns.length > 1 ? "s" : ""}: <b>{result.missingColumns.join(", ")}</b>.</div>}
        {result.newDepartments.length > 0 && <div className="rounded-[10px] px-4 py-3 text-[13px] border border-current/15 bg-info-soft text-ink-2">New departments will be created: <b>{result.newDepartments.join(", ")}</b>.</div>}
        {result.ignoredColumns.length > 0 && <div className="rounded-[10px] px-4 py-3 text-[13px] border border-current/15 bg-info-soft text-ink-2">These columns are not recognised and will be ignored: {result.ignoredColumns.join(", ")}.</div>}
        {(result.withSalary || result.withBank > 0) && <div className="rounded-[10px] px-4 py-3 text-[13px] border border-current/15 bg-info-soft text-ink-2">Includes {[result.withSalary && "salaries", result.withBank > 0 && `bank details for ${result.withBank}`].filter(Boolean).join(" and ")}. Bank details are stored encrypted.</div>}

        {result.issues.length > 0 && <div className="card" >
          <div className="px-5 py-4 border-b border-line"><h3 className="font-semibold">Fix these in your file, then choose it again</h3><p className="text-[12.5px] text-ink-3">Row numbers are the rows in Excel. Nothing has been imported.</p></div>
          <div className="overflow-x-auto max-h-[420px]"><table className="table"><thead><tr><th>Row</th><th>Column</th><th>Problem</th></tr></thead>
            <tbody>{result.issues.slice(0, 300).map((x, i) => <tr key={i}><td className="num">{x.row}</td><td>{x.column}</td><td className="text-danger">{x.message}</td></tr>)}</tbody></table></div>
        </div>}

        <div className="card">
          <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 flex-wrap"><h3 className="font-semibold">Preview</h3>
            {ok && <button className="btn btn-primary" disabled={pending} onClick={() => start(async () => { const r = await commit(fd()); if (r.ok) setDone(r.message); else setError(r.message); })}><Upload size={16} /> {pending ? "Importing…" : `Import ${result.rows.length} employee${result.rows.length === 1 ? "" : "s"}`}</button>}</div>
          <div className="overflow-x-auto max-h-[480px]"><table className="table"><thead><tr><th>Row</th><th>Employee no</th><th>Name</th><th>Department</th><th>Job title</th><th>Joined</th><th></th></tr></thead>
            <tbody>{result.rows.slice(0, 500).map((r) => <tr key={r.row}><td className="num text-ink-3">{r.row}</td><td className="num">{r.employeeNo}</td><td className="font-medium">{r.fullName}</td><td>{r.department}</td><td>{r.jobTitle}</td><td className="num">{r.joinDate}</td>
              <td>{r.ok ? <CheckCircle2 size={16} className="text-success" /> : <AlertTriangle size={16} className="text-danger" />}</td></tr>)}</tbody></table></div>
        </div>
      </>}
    </div>
  );
}
