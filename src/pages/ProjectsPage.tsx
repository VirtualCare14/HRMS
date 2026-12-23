import React from "react";
import { EssProjectsView } from "../components/ess/EssProjectsView.tsx";
import { heroBannerClass } from "../components/ui/Primitives.tsx";

export const ProjectsPage: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  return (
    <div className="space-y-5">
      <div className={heroBannerClass}>
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Projects</h1>
          <p className="text-sm text-ink-muted mt-1">
            See who is working on each project and review project change requests.
          </p>
        </div>
      </div>

      <EssProjectsView onNotify={onNotify} mode="manage" />
    </div>
  );
};
