import { useEffect, useState } from "react";
import { apiRequest } from "./dashboardApi";

// Retain the existing task creation choices; only persisted categories come from the API.
const existingChoices = ["Work", "Personal", "Finance", "Study", "Health", "Other"];

export function useTaskCategoryOptions() {
  const [saved, setSaved] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let controller: AbortController;
    const load = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      apiRequest<{ id: number; name: string }[]>("/task-categories/options", { signal: current.signal }).then(rows => {
        if (!current.signal.aborted) { setSaved(rows.map(row => row.name)); setError(""); }
      }).catch(reason => {
        if (!current.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load saved task categories.");
      });
    };
    load();
    window.addEventListener("focus", load);
    return () => { controller?.abort(); window.removeEventListener("focus", load); };
  }, [revision]);
  const choices = new Map(existingChoices.map(name => [name.toLowerCase(), name]));
  for (const name of saved) choices.set(name.toLowerCase(), name);
  return { categories: Array.from(choices.values()), error, retry: () => setRevision(value => value + 1) };
}
