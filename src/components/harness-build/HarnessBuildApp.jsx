/** @jsxImportSource react */
// The landing: the design's HarnessBuild (specs/Harness Build.dc.html), compiled when the site builds instead of in the
// visitor's browser. The page sets window.OM_SCENES, OM_PLAYBACK and TWEAK_DEFAULTS first, as the design's helmet did;
// the three modules load in the design's order and publish their names on window, as they did there.
import React from "react";
import "./ask-bridge.js";
import "./animations-v3.jsx";
import "./tweaks-panel.jsx";
import "./harness-build.jsx";

export default function HarnessBuildApp() {
  const HarnessBuild = window.HarnessBuild;
  // a frame meter for checks on a phone (perf-meter.js): ?perf shows it, ?perf=auto scrolls and reports a run
  React.useEffect(() => {
    const perf = new URLSearchParams(window.location.search).get("perf");
    if (perf != null) import("./perf-meter.js").then((m) => m.mountPerfMeter(perf));
  }, []);
  return <HarnessBuild />;
}
