import { createContext, useContext, type Dispatch, type SetStateAction } from "react";

type WorkspaceState = {
  openNavigation: () => void;
  theme: "dark" | "light";
  setTheme: Dispatch<SetStateAction<"dark" | "light">>;
};
export const WorkspaceContext = createContext<WorkspaceState | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("Workspace layout is required");
  return context;
}
