import { useState } from "react";
import { sha256File } from "../lib/hash";
import { Hash } from "./common";

/**
 * File picker that computes the SHA-256 locally (FR-04). The file is only read by the browser:
 * it is never uploaded anywhere. Calls `onHash` with the 0x-prefixed hash.
 */
export function FileHasher({ onHash, label = "Evidence file" }: { onHash: (hash: string, file: File) => void; label?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [hash, setHash] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setHash("");
    setError("");
    setProgress(0);
    try {
      const h = await sha256File(f, setProgress);
      setHash(h);
      onHash(h, f);
    } catch (e) {
      setError(`Could not read the file: ${(e as Error).message}`);
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="field">
      <label>{label}</label>
      <label className="dropzone">
        <input type="file" onChange={(e) => pick(e.target.files?.[0])} />
        {file ? (
          <span>
            <strong>{file.name}</strong> <span className="muted">({(file.size / 1024 / 1024).toFixed(2)} MB)</span>
          </span>
        ) : (
          <span>Click to choose a file. It is hashed on this computer and never uploaded.</span>
        )}
      </label>
      {progress !== null && (
        <div className="progress">
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
          <span>Computing SHA-256… {Math.round(progress * 100)}%</span>
        </div>
      )}
      {hash && (
        <div className="small">
          SHA-256: <Hash value={hash} />
        </div>
      )}
      {error && <div className="alert bad">{error}</div>}
    </div>
  );
}
