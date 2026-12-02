(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  if (!app) {
    throw new Error("Context Tracker panel root (#app) is missing.");
  }

  let state = null;
  let confirmClear = false;
  let seenCapture = null;
  let helperChoice = null;
  let helperKey = "";
  let helperMessageInput = "";
  let attributingMessage = null;
  let copiedSecuritySnippet = false;
  let activeSelection = "";
  let actionsMenuOpen = false;
  let scrollAnchorAfterRender = null;

  let callsScrollTop = 0;
  let inspectorScrollTop = 0;
  let feedScrollTop = 0;

  const savedLayout = (function () {
    try {
      return (vscode && vscode.getState && vscode.getState()) || {};
    } catch {
      return {};
    }
  })();

  let callsWidth = typeof savedLayout.callsWidth === "number" ? savedLayout.callsWidth : 280;
  let copilotWidth = typeof savedLayout.copilotWidth === "number" ? savedLayout.copilotWidth : 380;
  let isCallsCollapsed = Boolean(savedLayout.isCallsCollapsed);
  let isCopilotOpen = savedLayout.isCopilotOpen !== undefined ? Boolean(savedLayout.isCopilotOpen) : true;
  let isCopilotMaximized = Boolean(savedLayout.isCopilotMaximized);
  let activeSidebarTab = ["calls", "inspector", "copilot"].includes(savedLayout.activeSidebarTab) ? savedLayout.activeSidebarTab : "calls"; // "calls" | "inspector" | "copilot"
  let setupOverride = typeof savedLayout.setupOverride === "boolean" ? savedLayout.setupOverride : null;
  let compositionMode = savedLayout.compositionMode === "source" ? "source" : "role"; // "role" | "source"
  let seenOfferKey = "";

  const expandedBlocks = new Set();
  const expandedToolSchemas = new Set();
  const showRawToolsJson = new Map();
  const expandedSourceSlices = new Set();
  const collapsedRunGroups = new Set();
  const expandedTraceGroups = new Set();
  const dismissedPatchIds = new Set();

  function saveLayoutState(updates) {
    try {
      vscode.setState({
        callsWidth,
        copilotWidth,
        isCallsCollapsed,
        isCopilotOpen,
        isCopilotMaximized,
        activeSidebarTab,
        setupOverride,
        compositionMode,
        ...updates,
      });
    } catch {
      // ignore
    }
  }

  const SPAN_EXAMPLE = [
    "{",
    '  "id": "my-request-1",',
    '  "spans": [',
    "    {",
    '      "quote": "Answer only from the product docs.",',
    '      "file": "prompts/system.md",',
    '      "startLine": 2,',
    '      "endLine": 2',
    "    }",
    "  ]",
    "}",
  ].join("\n");

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICON_PATHS = {
    layers: '<path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.72 0-1.25.4-1.51 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    chevronDown: '<polyline points="6 9 12 15 18 9"/>',
    chevronRight: '<polyline points="9 18 15 12 9 6"/>',
    chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    warning: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    minimize: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
    terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  };

  function icon(name) {
    const wrap = document.createElement("span");
    wrap.className = "ct-icon";
    wrap.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.75");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.innerHTML = ICON_PATHS[name] || "";
    wrap.appendChild(svg);
    return wrap;
  }

  document.addEventListener("mouseup", () => {
    if (document.body.classList.contains("is-resizing-col")) {
      return;
    }
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        return;
      }
      const text = sel.toString().trim();
      if (state && text.length >= 8 && text !== activeSelection) {
        activeSelection = text;
        syncSelectionBar();
      }
    }, 50);
  });

  document.addEventListener("click", (e) => {
    const target = e.target;
    if (actionsMenuOpen && target && target.closest && !target.closest(".composer-dock")) {
      actionsMenuOpen = false;
      render();
      return;
    }
    const btn = target && target.closest ? target.closest(".section-jump-link") : null;
    if (!btn) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const sectionId = btn.getAttribute("data-section-id");
    if (sectionId) {
      jumpToSectionFromChat(sectionId);
    }
  });

  window.addEventListener("message", (event) => {
    if (!event.data || event.data.type !== "state") {
      return;
    }
    state = event.data.state;
    if (state.helper && !state.helper.busy) {
      attributingMessage = null;
    }
    const offer = state.helper && state.helper.offer;
    const offerKey = offer ? offer.relativeFile + ":" + offer.line + ":" + offer.url : "";
    if (offerKey && offerKey !== seenOfferKey) {
      seenOfferKey = offerKey;
      setupOverride = true;
    } else if (!offerKey) {
      seenOfferKey = "";
    }
    render();
  });

  vscode.postMessage({ type: "ready" });
  render();

  function render() {
    const existingCalls = document.getElementById("calls-list");
    const existingInspector = document.getElementById("inspector-pane");
    const existingFeed = document.getElementById("helper-feed");
    if (existingCalls) callsScrollTop = existingCalls.scrollTop;
    if (existingInspector) inspectorScrollTop = existingInspector.scrollTop;
    if (existingFeed) feedScrollTop = existingFeed.scrollTop;

    const sameCapture = state && state.selectedId === seenCapture;
    const activeIsHelperInput = document.activeElement && document.activeElement.classList.contains("helper-input");

    try {
      app.replaceChildren();
      if (!state || !state.project) {
        app.append(welcome());
        return;
      }
      app.append(shell());
      seenCapture = state.selectedId;

      const newCalls = document.getElementById("calls-list");
      if (newCalls) newCalls.scrollTop = callsScrollTop;

      const newInspector = document.getElementById("inspector-pane");
      if (newInspector && sameCapture) newInspector.scrollTop = inspectorScrollTop;

      const newFeed = document.getElementById("helper-feed");
      if (newFeed) {
        if (!sameCapture || (state.helper && state.helper.busy)) {
          newFeed.scrollTop = newFeed.scrollHeight;
        } else {
          newFeed.scrollTop = feedScrollTop;
        }
      }

      if (scrollAnchorAfterRender && sameCapture) {
        const anchor = document.getElementById(scrollAnchorAfterRender);
        if (anchor) anchor.scrollIntoView({ block: "nearest" });
      }
      scrollAnchorAfterRender = null;

      if (activeIsHelperInput) {
        const input = document.querySelector(".helper-input");
        if (input) input.focus();
      }
      if (activeSelection) {
        syncSelectionBar();
      }
    } catch (error) {
      app.replaceChildren();
      app.append(h("p", { class: "banner" }, error instanceof Error ? error.message : "The prompt view failed to draw."));
    }
  }

  function renderKeepingSection(anchorId) {
    scrollAnchorAfterRender = anchorId;
    render();
  }

  function welcome() {
    return h("div", { class: "welcome-wrap" },
      h("section", { class: "welcome" },
        h("div", { class: "row", style: "gap:8px;" },
          icon("layers"),
          h("h1", null, "Context Tracker")),
        h("p", { class: "lede" }, "Load a project, connect capture to your app's model endpoint, and inspect every prompt sent to the model."),
        h("ol", { class: "steps" },
          h("li", null, "Click ", h("strong", null, "Load a project"), " and choose the app folder."),
          h("li", null, "Open ", h("strong", null, "Setup"), " if needed to connect Meta AI and find your model URL, then click ", h("strong", null, "Start capture"), "."),
          h("li", null, "Restart your app and send a prompt — calls appear in the ", h("strong", null, "Calls"), " rail.")),
        h("div", { class: "row" },
          h("button", { class: "primary", onClick: send("openProject") }, icon("folder"), "Load a project"))));
  }

  function hasSetupAttention() {
    const recorder = state.recorder || {};
    const helper = state.helper || {};
    const mobile = recorder.mobile || {};
    return Boolean(
      !helper.keySaved ||
      (recorder.endpoints || []).length === 0 ||
      helper.offer ||
      helper.connectOpen ||
      recorder.error ||
      recorder.missedHint ||
      (recorder.running && mobile.isStale) ||
      (mobile.isAndroid && !mobile.cleartextPermitted)
    );
  }

  function isSetupOpen() {
    if (setupOverride !== null) {
      return setupOverride;
    }
    const recorder = state.recorder || {};
    const helper = state.helper || {};
    return Boolean(
      helper.connectOpen ||
      helper.offer ||
      recorder.error ||
      (!recorder.running && state.captures.length === 0 && (!helper.keySaved || (recorder.endpoints || []).length === 0))
    );
  }

  function shell() {
    const surface = document.body.dataset.surface;
    return h("div", { class: "app-shell", id: "shell" },
      topStrip(surface),
      isSetupOpen() ? setupDrawer() : null,
      surface === "sidebar" ? sidebarWorkspace() : editorWorkspace());
  }

  function topStrip(surface) {
    const project = state.project;
    const recorder = state.recorder || {};
    const helper = state.helper || {};
    const endpoints = recorder.endpoints || [];
    const activeEndpoint = endpoints.find((e) => e.active) || endpoints[0];
    const setupOpen = isSetupOpen();
    const attention = hasSetupAttention();
    const isBusy = Boolean(helper.busy);
    const pendingPatches = countPendingPatches(helper.activity);

    let statusText = "Off";
    if (recorder.running) {
      const count = recorder.requestCount || 0;
      const uptime = recorder.uptimeSeconds || 0;
      statusText = recorder.trafficState === "active"
        ? `:47321 · ${count} req${count === 1 ? "" : "s"} (${uptime}s)`
        : `:47321 · listening (${uptime}s)`;
    }

    const endpointControl = endpoints.length > 1
      ? h("select", {
          class: "endpoint-select",
          title: "Active model endpoint (switch anytime)",
          onChange: (e) => post({ type: "selectEndpoint", id: e.target.value }),
        },
        ...endpoints.map((ep) => h("option", {
          value: ep.id,
          selected: Boolean(ep.active),
        }, (ep.kind === "local" ? "Local: " : "API: ") + ep.label)))
      : activeEndpoint
        ? h("span", { class: "quiet truncate", style: "max-width:170px;", title: activeEndpoint.label + (activeEndpoint.file ? " (" + activeEndpoint.file + ")" : "") },
            (activeEndpoint.kind === "local" ? "Local: " : "API: ") + activeEndpoint.label)
        : null;

    return h("header", { class: "top-strip" },
      h("div", { class: "top-strip-left" },
        h("button", {
          class: "ghost project-pill",
          onClick: send("openProject"),
          title: `${project.name} · ${project.fileCount.toLocaleString("en-US")} files indexed. Click to switch project.`,
        },
          icon("folder"),
          h("span", { class: "truncate", style: "max-width:140px;" }, project.name)),
        recorder.mobile && recorder.mobile.isAndroid
          ? h("span", {
              class: "mini-pill",
              title: recorder.mobile.deviceLabel || "Android project detected",
            }, recorder.mobile.bridged ? "ADB Bridged" : "Android")
          : null,
        h("span", { class: "status-pill" + (recorder.running ? " live" : "") },
          h("span", { class: "status-dot" + (recorder.running ? " live" : "") }),
          h("span", null, statusText)),
        endpointControl,
        isBusy
          ? h("button", { class: "primary", disabled: true }, "Working…")
          : recorder.running
            ? h("button", { class: "secondary", onClick: send("stopCapture") }, icon("stop"), "Stop")
            : h("button", { class: "primary", onClick: send("startCapture") }, icon("play"), "Capture"),
        recorder.running
          ? h("button", {
              class: "ghost",
              onClick: send("troubleshootConnection"),
              title: "Diagnose why requests might be bypassing port 47321",
            }, icon("wrench"), "Troubleshoot")
          : null),
      h("div", { class: "top-strip-right" },
        h("button", {
          class: "ghost" + (setupOpen ? " active" : ""),
          onClick: () => {
            setupOverride = !setupOpen;
            saveLayoutState({ setupOverride });
            render();
          },
          title: "Project setup, endpoints, and Meta AI settings",
        },
          icon("settings"),
          "Setup",
          attention && !setupOpen ? h("span", { class: "alert-dot", title: "Needs attention" }) : null),
        h("button", {
          class: "ghost icon-only",
          onClick: send("showLog"),
          title: "Show output log",
        }, icon("terminal")),
        surface === "sidebar"
          ? h("button", {
              class: "secondary",
              onClick: send("openBeside"),
              title: "Open full workspace in an editor tab",
            }, icon("external"), "Expand")
          : [
              h("button", {
                class: "ghost" + (!isCallsCollapsed ? " active" : ""),
                onClick: () => {
                  isCallsCollapsed = !isCallsCollapsed;
                  saveLayoutState({ isCallsCollapsed });
                  render();
                },
                title: isCallsCollapsed ? "Show Calls rail" : "Hide Calls rail",
              }, icon("sidebar"), `Calls (${state.captures.length})`),
              h("button", {
                class: "ghost" + (isCopilotOpen ? " active" : "") + (isBusy ? " pulse" : ""),
                onClick: () => {
                  isCopilotOpen = !isCopilotOpen;
                  if (!isCopilotOpen) isCopilotMaximized = false;
                  saveLayoutState({ isCopilotOpen, isCopilotMaximized });
                  render();
                },
                title: isCopilotOpen ? "Hide Co-Pilot pane" : "Show Co-Pilot pane",
              },
                icon("sparkles"),
                isBusy ? "Working…" : "Co-Pilot",
                pendingPatches > 0 ? h("span", { class: "mini-pill" }, String(pendingPatches)) : null),
            ]));
  }

  function setupDrawer() {
    const project = state.project;
    const recorder = state.recorder || {};
    const helper = state.helper || {};
    const endpoints = recorder.endpoints || [];
    const mobile = recorder.mobile || {};
    const needsKey = !helper.keySaved;
    const canFind = Boolean(helper && !helper.busy && !recorder.running);

    if (!helperChoice && helper.model) {
      helperChoice = helper.model;
    }

    const showSteps = !recorder.running && state.captures.length === 0;
    const credentialsExpanded = needsKey || helper.connectOpen;

    return h("section", { class: "setup-drawer" },
      h("div", { class: "spread" },
        h("strong", { style: "font-size:12.5px;" }, "Setup & Connection"),
        h("button", {
          class: "ghost icon-only",
          onClick: () => {
            setupOverride = false;
            saveLayoutState({ setupOverride: false });
            render();
          },
          title: "Close setup drawer",
        }, icon("close"))),
      recorder.error ? h("p", { class: "banner" }, recorder.error) : null,
      recorder.missedHint ? h("p", { class: "banner warning" }, recorder.missedHint) : null,
      recorder.running && mobile.isStale
        ? h("div", { class: "banner warning row" },
            icon("warning"),
            h("span", null, h("strong", null, "Re-run app in Android Studio: "), "APK is older than the redirected endpoint."))
        : null,
      mobile.isAndroid && !mobile.cleartextPermitted
        ? h("div", { class: "banner warning spread" },
            h("span", null, h("strong", null, "Cleartext HTTP blocked: "), "Android 9+ requires network_security_config.xml to reach port 47321."),
            h("button", {
              class: "secondary",
              onClick: () => {
                copyToClipboard(mobile.remediationSnippet || "");
                copiedSecuritySnippet = true;
                render();
                setTimeout(() => { copiedSecuritySnippet = false; render(); }, 2200);
              },
            }, icon("copy"), copiedSecuritySnippet ? "Copied XML" : "Copy XML"))
        : null,
      helper.offer
        ? h("div", { class: "note spread", style: "flex-wrap:wrap;" },
            h("div", { class: "stack", style: "gap:2px;" },
              h("strong", null, helper.offer.explanation ? "Switch model address?" : "Model address found"),
              h("span", { class: "quiet" }, `${helper.offer.relativeFile} line ${helper.offer.line} · ${helper.offer.url}`),
              helper.offer.explanation ? h("span", { class: "quiet" }, helper.offer.explanation) : null),
            !recorder.running
              ? h("div", { class: "row" },
                  h("button", { class: "primary", onClick: send("confirmAddress") }, icon("check"), helper.offer.explanation ? "Switch connection" : "Use this address"),
                  h("button", { class: "ghost", onClick: send("dismissAddress") }, "Dismiss"))
              : null)
        : null,
      h("div", { class: "setup-grid" },
        h("div", { class: "setup-section" },
          h("div", { class: "setup-section-title" },
            h("span", null, "Project & Model Address"),
            h("div", { class: "row", style: "gap:4px;" },
              project.indexing ? null : h("button", { class: "ghost", onClick: send("reindex") }, icon("refresh"), "Reindex"),
              h("button", { class: "ghost", onClick: send("openProject") }, "Change"))),
          h("p", { class: "quiet" }, project.indexing ? "Indexing workspace files…" : `${project.fileCount.toLocaleString("en-US")} files indexed${project.truncated ? " (limit reached)" : ""}`),
          endpoints.length > 0
            ? h("div", { class: "endpoint-list" },
                ...endpoints.map((item) => h("button", {
                  type: "button",
                  class: "endpoint-choice" + (item.active ? " active" : "") + (item.kind === "local" ? " kind-local" : " kind-api"),
                  onClick: () => post({ type: "selectEndpoint", id: item.id }),
                },
                  h("span", { class: "endpoint-kind" }, item.kind === "local" ? "Local" : "API"),
                  h("span", { class: "endpoint-main" },
                    h("strong", null, item.label),
                    h("span", null, [item.file, item.key && item.key !== "helper" ? item.key : ""].filter(Boolean).join(" · "))),
                  item.active && recorder.running ? h("span", { class: "mini-pill" }, "Live") : null)))
            : recorder.found
              ? h("p", { class: "quiet" }, recorder.found)
              : h("p", { class: "quiet" }, "No model address configured yet."),
          canFind
            ? h("div", { class: "row" },
                h("button", {
                  class: "secondary",
                  disabled: needsKey,
                  onClick: needsKey ? undefined : send("findAddress"),
                  title: needsKey ? "Save your Meta API key first" : "Search workspace for model API endpoint",
                }, icon("search"), "Find address"))
            : null),
        h("div", { class: "setup-section" },
          h("div", { class: "setup-section-title" },
            h("span", null, "Meta AI Brain"),
            !needsKey
              ? h("button", { class: "ghost", onClick: send("openHelper") }, helper.connectOpen ? "Hide key" : "Change key")
              : null),
          !credentialsExpanded
            ? h("p", { class: "quiet" }, `Connected (${helperChoiceLabel(helper.model) || "Meta AI"}).`)
            : h("div", { class: "stack", style: "gap:8px;" },
                h("p", { class: "quiet" }, "API key stays in VS Code keychain and is sent only to Meta. Muse Spark 1.3 Contributor is lower cost."),
                h("label", { class: "field" }, "Model",
                  h("select", { onChange: (e) => { helperChoice = e.target.value; } },
                    h("option", { value: "", selected: !helperChoice }, "Choose a Meta model"),
                    ...(helper.choices || []).map((c) => h("option", { value: c.id, selected: c.id === helperChoice }, c.label)))),
                h("label", { class: "field" }, helper.keySaved ? "Replace saved API key" : "API key",
                  h("input", {
                    type: "password",
                    value: helperKey,
                    placeholder: helper.keySaved ? "•••••••• (saved)" : "Paste Meta Model API key",
                    onInput: (e) => { helperKey = e.target.value; },
                  })),
                h("div", { class: "row" },
                  h("button", { class: "primary", onClick: saveHelper }, "Save API key"))),
          helper.status ? h("p", { class: helper.busy ? "note" : "quiet" }, helper.status) : null),
        showSteps
          ? h("div", { class: "setup-section" },
              h("div", { class: "setup-section-title" }, "Quick Start"),
              h("ol", { class: "steps" },
                h("li", null, needsKey ? "Save your Meta API key." : "Meta API key connected."),
                h("li", null, endpoints.length > 0 ? "Confirm your model endpoint on the left." : "Click Find address to locate your model URL."),
                h("li", null, "Click ", h("strong", null, "Capture"), " — Context Tracker proxies traffic through port 47321."),
                h("li", null, "Restart your app and send a prompt.")))
          : null));
  }

  function editorWorkspace() {
    const showCalls = !isCallsCollapsed && !isCopilotMaximized;
    const showInspector = !(isCopilotOpen && isCopilotMaximized);

    return h("div", { class: "workspace-body" },
      showCalls ? callsRail(true) : null,
      showCalls && showInspector ? gutterEl("calls", () => callsWidth, (w) => {
        callsWidth = w;
        const el = document.getElementById("calls-rail");
        if (el) el.style.width = w + "px";
      }, () => saveLayoutState({ callsWidth }), 280, 210, 460) : null,
      showInspector ? h("main", { class: "inspector-pane", id: "inspector-pane" }, inspectorView()) : null,
      isCopilotOpen && showInspector ? gutterEl("copilot", () => copilotWidth, (w) => {
        copilotWidth = w;
        const el = document.getElementById("copilot-pane");
        if (el) el.style.width = w + "px";
      }, () => saveLayoutState({ copilotWidth }), 380, 280, 720, true) : null,
      isCopilotOpen ? copilotPane(true) : null);
  }

  function sidebarWorkspace() {
    const hasCapture = Boolean(state.selected);
    const activeTab = !hasCapture && activeSidebarTab === "inspector" ? "calls" : activeSidebarTab;

    return h("div", { class: "stack", style: "flex:1 1 0;min-height:0;gap:0;" },
      h("div", { class: "sidebar-tabs" },
        h("button", {
          class: "tab-btn" + (activeTab === "calls" ? " active" : ""),
          onClick: () => { activeSidebarTab = "calls"; saveLayoutState({ activeSidebarTab }); render(); },
        }, `Calls (${state.captures.length})`),
        h("button", {
          class: "tab-btn" + (activeTab === "inspector" ? " active" : ""),
          disabled: !hasCapture,
          onClick: () => { activeSidebarTab = "inspector"; saveLayoutState({ activeSidebarTab }); render(); },
        }, "Inspector"),
        h("button", {
          class: "tab-btn" + (activeTab === "copilot" ? " active" : "") + (state.helper && state.helper.busy ? " pulse" : ""),
          onClick: () => { activeSidebarTab = "copilot"; saveLayoutState({ activeSidebarTab }); render(); },
        }, state.helper && state.helper.busy ? "Co-Pilot…" : "Co-Pilot")),
      h("div", { class: "sidebar-body" },
        activeTab === "calls"
          ? callsRail(false)
          : activeTab === "inspector"
            ? h("div", { class: "inspector-pane", id: "inspector-pane" }, inspectorView())
            : copilotPane(false)));
  }

  function gutterEl(id, getWidth, applyWidth, onSave, defaultW, minW, maxW, invert) {
    return h("div", {
      class: "split-gutter",
      id: "gutter-" + id,
      title: "Drag to resize · Double-click to reset",
      onMousedown: (e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startW = getWidth();
        const gutter = document.getElementById("gutter-" + id);
        if (gutter) gutter.classList.add("dragging");
        document.body.classList.add("is-resizing-col");

        function onMove(ev) {
          ev.preventDefault();
          const delta = invert ? (startX - ev.clientX) : (ev.clientX - startX);
          const next = Math.max(minW, Math.min(maxW, Math.round(startW + delta)));
          applyWidth(next);
        }
        function onUp() {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          document.body.classList.remove("is-resizing-col");
          if (gutter) gutter.classList.remove("dragging");
          onSave();
        }
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      },
      onDblclick: () => {
        applyWidth(defaultW);
        onSave();
        render();
      },
    });
  }

  function callsRail(isEditor) {
    const captures = state.captures || [];
    const grouped = groupCapturesByRun(captures);

    return h("aside", {
      class: "calls-rail",
      id: "calls-rail",
      style: isEditor ? `width:${callsWidth}px;` : "",
    },
      h("div", { class: "calls-rail-header" },
        h("span", { class: "calls-rail-title" }, `Calls (${captures.length})`),
        captures.length > 0
          ? h("button", { class: "ghost", onClick: requestClear }, confirmClear ? "Confirm clear?" : "Clear")
          : null),
      h("div", { class: "calls-list", id: "calls-list" },
        captures.length === 0
          ? h("p", { class: "quiet", style: "padding:10px;" }, "No calls captured yet. Send a prompt from your app.")
          : grouped.map((entry) => entry.kind === "run" ? renderRunGroup(entry) : renderCallItem(entry.capture, false))));
  }

  function groupCapturesByRun(captures) {
    const out = [];
    const runBuckets = new Map();
    for (const c of captures) {
      if (c.run && c.run.hopCount > 1 && c.run.runId) {
        let bucket = runBuckets.get(c.run.runId);
        if (!bucket) {
          bucket = { kind: "run", runId: c.run.runId, captures: [] };
          runBuckets.set(c.run.runId, bucket);
          out.push(bucket);
        }
        bucket.captures.push(c);
      } else {
        out.push({ kind: "single", capture: c });
      }
    }
    return out;
  }

  function renderRunGroup(group) {
    const sorted = group.captures.slice().sort((a, b) => (a.run.hopIndex || 0) - (b.run.hopIndex || 0));
    const latest = sorted[sorted.length - 1];
    const first = sorted[0];
    const query = (first.run && first.run.triggeringUserQuery) || first.preview || "Agent Loop Run";
    const isCollapsed = collapsedRunGroups.has(group.runId);

    return h("div", { class: "run-group" },
      h("button", {
        class: "run-group-header",
        onClick: () => {
          if (collapsedRunGroups.has(group.runId)) {
            collapsedRunGroups.delete(group.runId);
          } else {
            collapsedRunGroups.add(group.runId);
          }
          render();
        },
      },
        h("div", { class: "row nowrap", style: "min-width:0;gap:5px;" },
          icon(isCollapsed ? "chevronRight" : "chevronDown"),
          h("span", { class: "truncate", style: "font-weight:600;" }, query)),
        h("span", { class: "mini-pill" }, `${sorted.length} hops · ${formatTime(latest.createdAt)}`)),
      isCollapsed
        ? null
        : h("div", { class: "run-group-items" },
            ...sorted.map((c) => renderCallItem(c, true))));
  }

  function renderCallItem(capture, inRunGroup) {
    const isSelected = capture.id === state.selectedId;
    const isPinned = capture.id === state.compareId;
    const status = capture.status ? String(capture.status) : capture.error ? "err" : "…";
    const hopLabel = inRunGroup && capture.run ? `Hop ${capture.run.hopIndex + 1}` : null;

    return h("div", {
      class: "call-item" + (isSelected ? " selected" : "") + (isPinned ? " pinned" : ""),
      onClick: () => {
        post({ type: "selectCapture", id: capture.id });
        if (document.body.dataset.surface === "sidebar") {
          activeSidebarTab = "inspector";
          saveLayoutState({ activeSidebarTab: "inspector" });
        }
        render();
      },
    },
      h("div", { class: "call-item-top" },
        h("span", { class: "call-model" }, hopLabel ? `${hopLabel} · ${capture.model}` : capture.model),
        h("div", { class: "call-actions" },
          state.captures.length > 1 && !isSelected
            ? h("button", {
                class: "ghost call-pin-btn",
                title: isPinned ? "Unpin comparison" : "Pin to compare side-by-side",
                onClick: (e) => {
                  e.stopPropagation();
                  post({ type: "pinCapture", id: capture.id });
                },
              }, icon("pin"), isPinned ? "Pinned" : "")
            : null,
          h("span", { class: "mini-pill" }, status))),
      h("div", { class: "call-preview" }, capture.preview),
      h("div", { class: "call-meta" },
        h("span", null, formatTime(capture.createdAt)),
        capture.fileSpanCount > 0 ? h("span", null, `· ${capture.fileSpanCount} links`) : null,
        capture.chatCount ? h("span", null, `· ${capture.chatCount} notes`) : null));
  }

  function requestClear() {
    if (!confirmClear) {
      confirmClear = true;
      render();
      return;
    }
    confirmClear = false;
    post({ type: "clearCaptures" });
  }

  function inspectorView() {
    if (!state.selected) {
      return h("div", { class: "inspector-empty" },
        h("h2", null, "Context Window Inspector"),
        h("p", { class: "quiet" }, "Select a call from the Calls rail to inspect its prompt sections, token budget, source file links, and model reply."),
        h("ol", { class: "steps" },
          h("li", null, "Ensure your model endpoint is configured in ", h("strong", null, "Setup"), "."),
          h("li", null, "Click ", h("strong", null, "Capture"), " in the top bar and restart your app."),
          h("li", null, "Send a prompt from your app and click the captured call.")));
    }

    if (state.compare) {
      const older = state.compare.createdAt <= state.selected.createdAt ? state.compare : state.selected;
      const newer = older === state.compare ? state.selected : state.compare;
      return h("div", { class: "stack" },
        h("div", { class: "compare-banner" },
          h("span", null, `Comparing ${older.model} (${formatTime(older.createdAt)}) vs ${newer.model} (${formatTime(newer.createdAt)})`),
          h("button", { class: "ghost", onClick: () => post({ type: "pinCapture", id: state.compare.id }) }, icon("close"), "Exit compare")),
        h("div", { class: "compare" },
          promptColumn(older, "Older"),
          promptColumn(newer, "Newer")));
    }

    return promptColumn(state.selected, null);
  }

  function promptColumn(capture, which) {
    const spans = flatten(capture);
    return h("section", { class: "prompt-column" },
      h("div", { class: "prompt-header" },
        h("div", { class: "stack", style: "gap:3px;" },
          h("h2", { class: "prompt-title" }, which ? `${which} · ${capture.model}` : capture.model),
          h("p", { class: "meta" }, [
            formatTime(capture.createdAt),
            capture.provider,
            capture.endpoint,
            capture.status ? `HTTP ${capture.status}` : "No status",
            `~${capture.estimatedTokens.toLocaleString("en-US")} tokens`,
            capture.fileSpanCount > 0 ? `${capture.fileSpanCount} file matches` : "No file matches",
          ].filter(Boolean).join(" · "))),
        h("button", {
          class: "ghost",
          onClick: () => post({ type: "deleteCapture", id: capture.id }),
          title: "Delete this captured call",
        }, icon("trash"), "Delete")),
      h("div", { class: "selection-bar-host" }),
      renderRunHopBar(capture),
      capture.error ? h("p", { class: "banner" }, capture.error) : null,
      renderCompositionBar(capture, spans),
      ...(capture.messages || []).map((message, idx) => renderMessage(capture, message, idx)),
      renderReplyCard(capture),
      which ? null : exactHelp());
  }

  function renderRunHopBar(capture) {
    const run = capture && capture.run;
    if (!run || !run.hopCount || run.hopCount <= 1) {
      return null;
    }
    const currentHopNum = run.hopIndex + 1;
    const totalHops = run.hopCount;
    const isFirst = run.hopIndex === 0;
    const isLast = run.hopIndex === totalHops - 1;
    const roleText = isFirst ? "Initial Prompt" : isLast ? "Final Turn" : "Tool Turn";
    const toolsSuffix = run.toolCalls && run.toolCalls.length > 0 ? ` (${run.toolCalls.join(", ")})` : "";

    const runCaptures = (state.captures || [])
      .filter((c) => c.run && c.run.runId === run.runId)
      .sort((a, b) => (a.run.hopIndex || 0) - (b.run.hopIndex || 0));

    const pills = [];
    for (let i = 0; i < totalHops; i++) {
      const target = runCaptures.find((c) => c.run && c.run.hopIndex === i);
      const targetId = target ? target.id : (i === run.hopIndex ? capture.id : null);
      pills.push(h("button", {
        class: "hop-pill" + (i === run.hopIndex ? " active" : ""),
        disabled: !targetId || i === run.hopIndex,
        onClick: () => targetId && post({ type: "selectCapture", id: targetId }),
      }, String(i + 1)));
    }

    return h("div", { class: "run-hop-bar" },
      h("div", { class: "row", style: "gap:6px;" },
        h("strong", null, `Hop ${currentHopNum}/${totalHops}`),
        h("span", { class: "quiet" }, `${roleText}${toolsSuffix}`)),
      h("div", { class: "row", style: "gap:4px;" },
        h("button", {
          class: "ghost icon-only",
          disabled: isFirst || !run.prevCaptureId,
          onClick: () => run.prevCaptureId && post({ type: "selectCapture", id: run.prevCaptureId }),
          title: "Previous hop",
        }, icon("chevronLeft")),
        h("div", { class: "hop-pills" }, ...pills),
        h("button", {
          class: "ghost icon-only",
          disabled: isLast || !run.nextCaptureId,
          onClick: () => run.nextCaptureId && post({ type: "selectCapture", id: run.nextCaptureId }),
          title: "Next hop",
        }, icon("chevronRight"))));
  }

  function renderCompositionBar(capture, spans) {
    const telemetry = capture.telemetry;
    const isBusy = Boolean(state.helper && state.helper.busy);
    const hasTelemetry = Boolean(telemetry && (telemetry.sections || []).length > 0);
    const mode = hasTelemetry && compositionMode === "role" ? "role" : "source";

    let barNodes = [];
    let legendNodes = [];
    const warnings = telemetry && telemetry.warnings ? telemetry.warnings : [];

    if (mode === "role") {
      const sections = telemetry.sections || [];
      const composition = telemetry.composition || [];
      barNodes = sections.map((sec) => h("button", {
        class: "comp-segment cat-" + sec.category,
        style: `flex:${Math.max(1, sec.tokenEstimate)} 1 0`,
        title: `${sec.heading || sec.toolName || sec.categoryLabel}: ${sec.tokenEstimate.toLocaleString("en-US")} tokens (${sec.tokenPercentage}%)\n${sec.what}`,
        onClick: () => scrollToSectionOrMessage(capture.id, sec.messageIndex, sec.sectionId),
      }));
      legendNodes = composition.map((item) => h("div", {
        class: "comp-legend-item",
        onClick: () => {
          const match = sections.find((s) => s.category === item.category);
          if (match) scrollToSectionOrMessage(capture.id, match.messageIndex, match.sectionId);
        },
      },
        h("span", { class: "swatch cat-" + item.category }),
        h("strong", null, item.categoryLabel),
        h("span", null, `${item.tokens.toLocaleString("en-US")}t (${item.percentage}%)`)));
    } else if (spans.length > 0) {
      const counts = { file: 0, reported: 0, attributed: 0, runtime: 0 };
      barNodes = spans.map((span) => {
        const cls = spanClass(span);
        counts[cls] += Math.max(1, span.text.length);
        return h("button", {
          class: "comp-segment bar-" + cls,
          style: `flex:${Math.max(1, span.text.length)} 1 0`,
          title: span.label,
          onClick: () => focusSpan(capture, span.id),
        });
      });
      const totalChars = Object.values(counts).reduce((a, b) => a + b, 0);
      const defs = [
        ["file", "Matched in project"],
        ["reported", "App-marked"],
        ["attributed", "AI-attributed"],
        ["runtime", "Dynamic / runtime"],
      ];
      legendNodes = defs
        .filter(([k]) => counts[k] > 0)
        .map(([k, label]) => h("div", { class: "comp-legend-item" },
          h("span", { class: "swatch bar-" + k }),
          h("strong", null, label),
          h("span", null, `${Math.round((counts[k] / totalChars) * 100)}%`)));
    }

    return h("section", { class: "composition-card", id: "telemetry-container" },
      h("div", { class: "spread" },
        h("div", { class: "row", style: "gap:6px;" },
          icon("chart"),
          h("strong", { style: "font-size:12.5px;" }, "Context Composition")),
        h("div", { class: "row", style: "gap:6px;" },
          hasTelemetry
            ? h("div", { class: "mode-toggle" },
                h("button", {
                  class: mode === "role" ? "active" : "",
                  onClick: () => { compositionMode = "role"; saveLayoutState({ compositionMode }); render(); },
                }, "By Role"),
                h("button", {
                  class: mode === "source" ? "active" : "",
                  onClick: () => { compositionMode = "source"; saveLayoutState({ compositionMode }); render(); },
                }, "By Source"))
            : null,
          h("button", {
            class: hasTelemetry ? "ghost" : "secondary",
            disabled: isBusy,
            onClick: () => post({ type: "analyzeTelemetry", captureId: capture.id }),
            title: "Run Meta AI architectural & token budget analysis",
          }, icon("bolt"), isBusy ? "Analyzing…" : hasTelemetry ? "Re-analyze" : "Analyze Anatomy"))),
      barNodes.length > 0 ? h("div", { class: "comp-bar", role: "group", "aria-label": "Context Composition" }, ...barNodes) : null,
      legendNodes.length > 0 ? h("div", { class: "comp-legend" }, ...legendNodes) : null,
      warnings.length > 0
        ? h("div", { class: "stack", style: "gap:4px;" },
            ...warnings.map((w) => h("div", { class: "block-advisory", style: "margin:0;" },
              icon("warning"),
              h("span", null, w))))
        : null);
  }

  function renderMessage(capture, message, messageIndex) {
    const telemetries = (message.telemetries && message.telemetries.length > 0)
      ? message.telemetries
      : (message.telemetry ? [message.telemetry] : []);
    const isTools = message.role === "tools";
    const activeScope = state.helper && state.helper.activeScope;
    const msgId = "message-" + capture.id + "-" + messageIndex;

    if (isTools && telemetries.length > 0) {
      return renderToolsSection(capture, message, messageIndex, telemetries, activeScope);
    }

    // 1-to-1 fast path: merge single telemetry + single span into ONE card
    if (telemetries.length === 1 && message.spans.length === 1) {
      return renderUnifiedSingleCard(capture, message, messageIndex, telemetries[0], message.spans[0], activeScope);
    }

    const hasFileSpan = message.spans.some((s) => s.kind === "file");
    const canAttribute = !hasFileSpan && message.role !== "assistant" && message.spans.length > 0;
    const isAttributing = attributingMessage === (capture.id + ":" + messageIndex);
    const isMsgScoped = sectionScopeMatches(activeScope, "msg-" + messageIndex, []);
    const messageScope = {
      kind: "section",
      sectionId: telemetries[0]?.sectionId || ("msg-" + messageIndex),
      messageIndex,
      label: `${message.roleLabel} (#${messageIndex + 1})`,
    };

    const slicesKey = capture.id + ":slices:" + messageIndex;
    const showSlices = expandedSourceSlices.has(slicesKey);
    const fileSpans = message.spans.filter((s) => s.kind === "file");

    return h("section", { class: "message-section", id: msgId },
      h("div", { class: "message-group-header" },
        h("div", { class: "message-group-title" },
          h("span", null, message.roleLabel),
          message.truncated ? h("span", { class: "mini-pill" }, "Truncated for display") : null,
          ...fileSpans.map((sp) => h("button", {
            class: "ghost block-file-link",
            onClick: () => openSpan(capture, sp),
            title: "Open source file in editor",
          }, icon("code"), shortFileLabel(sp)))),
        h("div", { class: "row", style: "gap:4px;" },
          h("button", {
            class: "ghost ask-ai-btn" + (isMsgScoped ? " active" : ""),
            onClick: () => setTargetScope(messageScope),
          }, icon("chat"), "Ask AI"),
          canAttribute && telemetries.length === 0
            ? h("button", {
                class: "ghost",
                disabled: isAttributing || (state.helper && state.helper.busy),
                onClick: () => attributeMessage(capture.id, messageIndex),
              }, icon("sparkles"), isAttributing ? "Tracing…" : "Trace in Code")
            : null)),
      telemetries.length > 0
        ? h("div", { class: "stack", style: "gap:6px;" },
            ...telemetries.map((t) => renderTelemetryCard(capture, message, messageIndex, t, activeScope)),
            message.spans.length > 0
              ? h("div", null,
                  h("button", {
                    class: "ghost",
                    onClick: () => {
                      if (showSlices) expandedSourceSlices.delete(slicesKey);
                      else expandedSourceSlices.add(slicesKey);
                      renderKeepingSection(msgId);
                    },
                  }, icon(showSlices ? "chevronDown" : "chevronRight"),
                    showSlices ? "Hide raw source slices" : `Source slices (${message.spans.length})`),
                  showSlices
                    ? h("div", { class: "stack", style: "gap:6px;margin-top:6px;" },
                        ...message.spans.map((span, sIdx) =>
                          renderSpanCard(capture, span, messageIndex, sIdx > 0 ? message.spans[sIdx - 1] : null, activeScope)))
                    : null)
              : null)
        : h("div", { class: "stack", style: "gap:6px;" },
            ...message.spans.map((span, sIdx) =>
              renderSpanCard(capture, span, messageIndex, sIdx > 0 ? message.spans[sIdx - 1] : null, activeScope))));
  }

  function renderUnifiedSingleCard(capture, message, messageIndex, t, span, activeScope) {
    const key = capture.id + ":" + span.id;
    const isScoped = sectionScopeMatches(activeScope, t.sectionId, [span.id, "span-" + key, "msg-" + messageIndex]);
    const origin = spanClass(span);
    const blockId = "section-" + capture.id + "-" + t.sectionId;
    const isExpanded = expandedBlocks.has(blockId);
    const opinion = t.secondOpinion;
    const showOpinion = opinion && opinion.verdict && opinion.verdict !== "recommended";
    const isAttributing = attributingMessage === (capture.id + ":" + messageIndex + ":" + span.id);

    const scopeObj = {
      kind: "section",
      sectionId: t.sectionId,
      messageIndex,
      category: t.category,
      categoryLabel: t.categoryLabel,
      label: t.heading || t.what || message.roleLabel,
    };

    return h("section", { class: "message-section", id: "message-" + capture.id + "-" + messageIndex },
      h("div", {
        class: "block-card origin-" + origin + (isScoped ? " is-scoped" : ""),
        id: blockId,
        "data-span-id": capture.id + ":" + span.id,
      },
        h("div", { class: "block-header", onClick: scopeHeaderClick(scopeObj) },
          h("div", { class: "block-header-meta" },
            h("span", { class: "badge-category cat-" + t.category }, t.heading || t.categoryLabel),
            span.file
              ? h("button", {
                  class: "ghost block-file-link",
                  onClick: (e) => { e.stopPropagation(); openSpan(capture, span); },
                  title: "Open in editor",
                }, shortFileLabel(span))
              : h("span", { class: "quiet" }, originLabel(span)),
            h("span", { class: "quiet" }, `${t.tokenEstimate.toLocaleString("en-US")}t · ${t.tokenPercentage}%`),
            showOpinion ? h("span", { class: "badge-verdict verdict-" + opinion.verdict }, opinion.verdictLabel) : null),
          h("div", { class: "block-header-actions" },
            span.canOpen
              ? h("button", {
                  class: "ghost",
                  onClick: (e) => { e.stopPropagation(); openSpan(capture, span); },
                  title: "Open source file",
                }, icon("external"), "Open")
              : null,
            span.kind === "runtime" && message.role !== "assistant"
              ? h("button", {
                  class: "ghost",
                  disabled: isAttributing || (state.helper && state.helper.busy),
                  onClick: (e) => { e.stopPropagation(); attributeSubSpan(capture.id, messageIndex, span.id, span.text); },
                }, icon("sparkles"), isAttributing ? "Tracing…" : "Trace")
              : null,
            h("button", {
              class: "ghost ask-ai-btn",
              onClick: (e) => { e.stopPropagation(); setTargetScope(scopeObj); },
            }, icon("chat"), "Ask AI"))),
        h("div", { class: "block-summary" },
          h("div", { class: "block-what" }, t.what),
          t.why ? h("div", { class: "block-why" }, t.why) : null),
        renderSectionAdvisory(t),
        renderCollapsibleCode(span.text, blockId, isExpanded)));
  }

  function renderTelemetryCard(capture, message, messageIndex, t, activeScope) {
    const blockId = "section-" + capture.id + "-" + t.sectionId;
    const isScoped = sectionScopeMatches(activeScope, t.sectionId, []);
    const isExpanded = expandedBlocks.has(blockId);
    const opinion = t.secondOpinion;
    const showOpinion = opinion && opinion.verdict && opinion.verdict !== "recommended";
    const rawSection = (capture.sections || []).find((s) => s.sectionId === t.sectionId);
    const isAttributing = attributingMessage === (capture.id + ":" + messageIndex);
    const canTrace = message.role !== "assistant" && !message.spans.some((s) => s.kind === "file");

    const scopeObj = {
      kind: "section",
      sectionId: t.sectionId,
      messageIndex,
      category: t.category,
      categoryLabel: t.categoryLabel,
      label: t.heading || t.what || t.categoryLabel,
    };

    return h("div", {
      class: "block-card" + (isScoped ? " is-scoped" : ""),
      id: blockId,
    },
      h("div", { class: "block-header", onClick: scopeHeaderClick(scopeObj) },
        h("div", { class: "block-header-meta" },
          h("span", { class: "badge-category cat-" + t.category }, t.heading || t.categoryLabel),
          h("span", { class: "quiet" }, `${t.tokenEstimate.toLocaleString("en-US")}t · ${t.tokenPercentage}%`),
          showOpinion ? h("span", { class: "badge-verdict verdict-" + opinion.verdict }, opinion.verdictLabel) : null),
        h("div", { class: "block-header-actions" },
          rawSection && rawSection.content
            ? h("button", {
                class: "ghost",
                onClick: (e) => {
                  e.stopPropagation();
                  if (isExpanded) expandedBlocks.delete(blockId);
                  else expandedBlocks.add(blockId);
                  renderKeepingSection(blockId);
                },
              }, icon(isExpanded ? "chevronDown" : "chevronRight"), isExpanded ? "Hide text" : "Text")
            : null,
          canTrace
            ? h("button", {
                class: "ghost",
                disabled: isAttributing || (state.helper && state.helper.busy),
                onClick: (e) => { e.stopPropagation(); attributeMessage(capture.id, messageIndex); },
              }, icon("sparkles"), isAttributing ? "Tracing…" : "Trace")
            : null,
          h("button", {
            class: "ghost ask-ai-btn",
            onClick: (e) => { e.stopPropagation(); setTargetScope(scopeObj); },
          }, icon("chat"), "Ask AI"))),
      h("div", { class: "block-summary" },
        h("div", { class: "block-what" }, t.what),
        t.why ? h("div", { class: "block-why" }, t.why) : null),
      renderSectionAdvisory(t),
      isExpanded && rawSection && rawSection.content
        ? h("div", { class: "block-code-wrap" }, h("pre", null, rawSection.content))
        : null);
  }

  function renderSpanCard(capture, span, messageIndex, prevSpan, activeScope) {
    const key = capture.id + ":" + span.id;
    const blockId = "span-" + key;
    const origin = spanClass(span);
    const isScoped = sectionScopeMatches(activeScope, span.id, [blockId]);
    const isExpanded = expandedBlocks.has(blockId);
    const isAttributing = attributingMessage === (capture.id + ":" + messageIndex + ":" + span.id);

    const scopeObj = {
      kind: "section",
      sectionId: span.id,
      messageIndex,
      label: span.file ? `Template: ${span.file}` : `Runtime state (msg #${messageIndex + 1})`,
    };

    const divider = prevSpan && prevSpan.kind !== span.kind
      ? h("div", { class: "block-boundary-divider" },
          span.kind === "runtime" ? "Dynamic runtime content" : "Source template")
      : null;

    const card = h("div", {
      class: "block-card origin-" + origin + (isScoped ? " is-scoped" : ""),
      id: blockId,
    },
      h("div", { class: "block-header", onClick: scopeHeaderClick(scopeObj) },
        h("div", { class: "block-header-meta" },
          h("span", { class: "block-origin-badge" }, originLabel(span)),
          span.file
            ? h("button", {
                class: "ghost block-file-link",
                onClick: (e) => { e.stopPropagation(); openSpan(capture, span); },
              }, shortFileLabel(span))
            : null),
        h("div", { class: "block-header-actions" },
          span.canOpen
            ? h("button", {
                class: "ghost",
                onClick: (e) => { e.stopPropagation(); openSpan(capture, span); },
              }, icon("external"), "Open")
            : null,
          span.kind === "runtime"
            ? h("button", {
                class: "ghost",
                disabled: isAttributing || (state.helper && state.helper.busy),
                onClick: (e) => { e.stopPropagation(); attributeSubSpan(capture.id, messageIndex, span.id, span.text); },
              }, icon("sparkles"), isAttributing ? "Tracing…" : "Trace")
            : null,
          h("button", {
            class: "ghost ask-ai-btn",
            onClick: (e) => { e.stopPropagation(); setTargetScope(scopeObj); },
          }, icon("chat"), "Ask AI"))),
      renderCollapsibleCode(span.text, blockId, isExpanded));

    return divider ? h("div", { class: "stack", style: "gap:4px;" }, divider, card) : card;
  }

  function renderToolsSection(capture, message, messageIndex, telemetries, activeScope) {
    const rawKey = capture.id + ":raw-tools:" + messageIndex;
    const isRawOpen = Boolean(showRawToolsJson.get(rawKey));
    const totalTokens = telemetries.reduce((sum, t) => sum + t.tokenEstimate, 0);
    const flagged = telemetries.filter((t) => t.secondOpinion && t.secondOpinion.verdict && t.secondOpinion.verdict !== "recommended").length;
    const sectionId = "section-" + capture.id + "-tools";

    return h("section", { class: "message-section", id: sectionId },
      h("div", { class: "message-group-header" },
        h("div", { class: "message-group-title" },
          h("span", null, `Tool Definitions (${telemetries.length})`),
          h("span", { class: "quiet", style: "font-weight:400;" }, `${totalTokens.toLocaleString("en-US")}t`),
          flagged > 0 ? h("span", { class: "badge-verdict verdict-bloat" }, `${flagged} flagged`) : null),
        h("button", {
          class: "ghost",
          onClick: () => {
            showRawToolsJson.set(rawKey, !isRawOpen);
            renderKeepingSection(sectionId);
          },
        }, icon(isRawOpen ? "chevronDown" : "chevronRight"), isRawOpen ? "Hide JSON" : "Raw JSON")),
      h("div", { class: "tools-list" },
        ...telemetries.map((t) => {
          const toolKey = capture.id + ":" + t.sectionId;
          const isOpen = expandedToolSchemas.has(toolKey);
          const isScoped = sectionScopeMatches(activeScope, t.sectionId, []);
          const opinion = t.secondOpinion;
          const showOpinion = opinion && opinion.verdict && opinion.verdict !== "recommended";
          const rowId = "section-" + capture.id + "-" + t.sectionId;
          const toolScope = {
            kind: "section",
            sectionId: t.sectionId,
            messageIndex,
            category: t.category,
            categoryLabel: t.categoryLabel,
            label: "Tool: " + (t.toolName || t.what),
          };

          return h("div", { class: "tool-row" + (isScoped ? " is-scoped" : ""), id: rowId },
            h("div", {
              class: "tool-row-head",
              onClick: () => {
                if (isOpen) expandedToolSchemas.delete(toolKey);
                else expandedToolSchemas.add(toolKey);
                renderKeepingSection(rowId);
              },
            },
              h("div", { class: "row", style: "gap:8px;min-width:0;" },
                icon(isOpen ? "chevronDown" : "chevronRight"),
                h("span", { class: "tool-name" }, t.toolName || "tool"),
                h("span", { class: "quiet" }, `${t.tokenEstimate.toLocaleString("en-US")}t · ${t.tokenPercentage}%`),
                showOpinion ? h("span", { class: "badge-verdict verdict-" + opinion.verdict }, opinion.verdictLabel) : null),
              h("div", { class: "block-header-actions" },
                h("button", {
                  class: "ghost ask-ai-btn",
                  onClick: (e) => { e.stopPropagation(); setTargetScope(toolScope); },
                }, icon("chat"), "Ask AI"))),
            isOpen
              ? h("div", { class: "tool-row-body" },
                  h("div", { class: "block-what" }, t.what),
                  t.why ? h("div", { class: "block-why" }, t.why) : null,
                  renderSectionAdvisory(t),
                  h("pre", null, t.content || ""))
              : null);
        })),
      isRawOpen
        ? h("div", { class: "stack", style: "gap:6px;" },
            ...message.spans.map((span, sIdx) =>
              renderSpanCard(capture, span, messageIndex, sIdx > 0 ? message.spans[sIdx - 1] : null, activeScope)))
        : null);
  }

  function renderSectionAdvisory(t) {
    const opinion = t.secondOpinion;
    const hasOpinion = Boolean(opinion && opinion.advice && opinion.verdict && opinion.verdict !== "recommended");
    const msg = hasOpinion ? opinion.advice : t.warning;
    if (!msg) {
      return null;
    }
    const isHigh = opinion && (opinion.verdict === "caution" || opinion.verdict === "security_risk");
    return h("div", { class: "block-advisory" + (isHigh ? " severity-high" : "") },
      icon("warning"),
      h("span", null, msg));
  }

  function renderCollapsibleCode(text, blockId, isExpanded) {
    const lines = text ? text.split("\n") : [];
    const needsCollapse = lines.length > 5 || (text && text.length > 360);
    const collapsed = needsCollapse && !isExpanded;
    return h("div", { class: "block-code-wrap" + (collapsed ? " is-collapsed" : "") },
      h("pre", null, text || ""),
      needsCollapse
        ? h("div", { class: "block-expand-bar" },
            h("button", {
              class: "ghost",
              onClick: (e) => {
                e.stopPropagation();
                if (isExpanded) expandedBlocks.delete(blockId);
                else expandedBlocks.add(blockId);
                renderKeepingSection(blockId);
              },
            }, icon(isExpanded ? "chevronDown" : "chevronRight"), isExpanded ? "Collapse text" : `Show full (${lines.length} lines)`))
        : null);
  }

  function renderReplyCard(capture) {
    const replyText = capture.reply && capture.reply.trim() ? capture.reply : "No text came back.";
    return h("section", { class: "reply-card" },
      h("div", { class: "block-header", style: "cursor:default;" },
        h("div", { class: "block-header-meta" },
          h("strong", { style: "font-size:12.5px;" }, "Model reply"),
          h("span", { class: "quiet" }, `~${capture.replyEstimatedTokens.toLocaleString("en-US")} tokens`))),
      h("pre", null, replyText));
  }

  function copilotPane(isEditor) {
    const helper = state.helper || {};
    const activity = helper.activity || [];
    const busy = Boolean(helper.busy);
    const modelName = helper.model ? (helperChoiceLabel(helper.model) || helper.model) : "Meta AI";
    const pendingPatches = countPendingPatches(activity);

    return h("aside", {
      class: "copilot-pane" + (isEditor && isCopilotMaximized ? " is-maximized" : ""),
      id: "copilot-pane",
      style: isEditor && !isCopilotMaximized ? `width:${copilotWidth}px;` : "",
    },
      h("section", { class: "helper-console", id: "helper-console" },
        h("div", { class: "helper-console-header" },
          h("div", { class: "row nowrap", style: "gap:6px;min-width:0;" },
            icon("sparkles"),
            h("span", { class: "helper-console-title" }, "Co-Pilot"),
            h("span", { class: "mini-pill truncate" }, modelName),
            busy ? h("span", { class: "mini-pill pulse" }, "Working…") : null),
          h("div", { class: "row nowrap", style: "gap:2px;" },
            pendingPatches >= 2
              ? h("button", {
                  class: "primary",
                  disabled: busy,
                  onClick: () => post({ type: "applyAllPatches" }),
                }, icon("check"), `Apply All (${pendingPatches})`)
              : null,
            activity.length > 0
              ? h("button", {
                  class: "ghost",
                  onClick: () => { dismissedPatchIds.clear(); post({ type: "clearHelperActivity" }); },
                  title: "Clear conversation",
                }, "Clear")
              : null,
            isEditor
              ? h("button", {
                  class: "ghost icon-only",
                  onClick: () => {
                    isCopilotMaximized = !isCopilotMaximized;
                    saveLayoutState({ isCopilotMaximized });
                    render();
                  },
                  title: isCopilotMaximized ? "Restore side-by-side" : "Maximize Co-Pilot",
                }, icon(isCopilotMaximized ? "minimize" : "maximize"))
              : null,
            isEditor
              ? h("button", {
                  class: "ghost icon-only",
                  onClick: () => {
                    isCopilotOpen = false;
                    isCopilotMaximized = false;
                    saveLayoutState({ isCopilotOpen: false, isCopilotMaximized: false });
                    render();
                  },
                  title: "Close Co-Pilot pane",
                }, icon("close"))
              : null)),
        h("div", { class: "helper-feed", id: "helper-feed" },
          activity.length === 0 ? helperEmptyState() : renderFeedItems(activity, busy)),
        composerDock()));
  }

  function helperEmptyState() {
    const hasCapture = Boolean(state.selected);
    const activeScope = state.helper && state.helper.activeScope;
    return h("div", { class: "helper-empty" },
      h("strong", null, hasCapture ? "Ask about this context window" : "Meta AI Project Assistant"),
      h("p", { class: "quiet" }, hasCapture
        ? "Detect contradicting instructions, prune token bloat, trace dynamic prompts to templates, or click any section to scope questions."
        : "Use Setup to connect a project, or ask questions about your codebase below."),
      h("div", { class: "starter-chips" },
        ...(hasCapture
          ? [
              h("button", { class: "chip-btn", onClick: () => post({ type: "quickAction", action: "detect_contradictions", scope: activeScope }) }, "Detect Contradictions"),
              h("button", { class: "chip-btn", onClick: () => post({ type: "quickAction", action: "optimize_context", scope: activeScope }) }, "Optimize & Prune"),
              h("button", { class: "chip-btn", onClick: () => post({ type: "quickAction", action: "explain_output" }) }, "Explain Output"),
            ]
          : [
              h("button", { class: "chip-btn", onClick: send("findAddress") }, "Find Address"),
              h("button", { class: "chip-btn", onClick: () => post({ type: "helperMessage", text: "Detect active local AI services on standard ports (Ollama, LM Studio, vLLM)." }) }, "Probe Local Services"),
            ])));
  }

  function renderFeedItems(activity, busy) {
    const out = [];
    let traceBuffer = [];

    function flushTrace(isTrailing) {
      if (traceBuffer.length === 0) return;
      const first = traceBuffer[0];
      const groupId = "trace-" + (first.timestamp || out.length) + "-" + traceBuffer.length;

      if (isTrailing && busy) {
        const last = traceBuffer[traceBuffer.length - 1];
        out.push(h("div", { class: "helper-status-line" },
          h("span", { class: "status-dot busy pulse" }),
          h("span", null, last.text || "Thinking…")));
      }

      const isOpen = expandedTraceGroups.has(groupId);
      const toolCount = traceBuffer.filter((t) => t.kind === "tool_call").length;
      const summaryLabel = toolCount > 0
        ? `${traceBuffer.length} agent steps (${toolCount} tool call${toolCount === 1 ? "" : "s"})`
        : `${traceBuffer.length} agent step${traceBuffer.length === 1 ? "" : "s"}`;

      out.push(h("div", { class: "activity-trace-group" },
        h("button", {
          class: "activity-trace-summary",
          onClick: () => {
            if (isOpen) expandedTraceGroups.delete(groupId);
            else expandedTraceGroups.add(groupId);
            render();
          },
        },
          h("span", null, summaryLabel),
          icon(isOpen ? "chevronDown" : "chevronRight")),
        isOpen
          ? h("div", { class: "activity-trace-list" }, ...traceBuffer.map(renderTraceStep))
          : null));
      traceBuffer = [];
    }

    for (let i = 0; i < activity.length; i++) {
      const item = activity[i];
      if (item.kind === "thought" || item.kind === "tool_call" || item.kind === "tool_result" || item.kind === "status") {
        traceBuffer.push(item);
      } else {
        flushTrace(false);
        const node = renderActivityItem(item);
        if (node) out.push(node);
      }
    }
    flushTrace(true);
    return out;
  }

  function renderTraceStep(item) {
    if (item.kind === "thought") {
      return h("div", { class: "trace-step" },
        h("span", { class: "trace-step-label" }, "Thought"),
        h("span", { class: "quiet" }, item.text));
    }
    if (item.kind === "tool_call") {
      return h("div", { class: "trace-step" },
        h("span", { class: "trace-step-label" }, `Tool: ${item.text}`),
        item.detail && item.detail !== "{}" && item.detail !== item.text ? h("pre", null, item.detail) : null);
    }
    if (item.kind === "tool_result") {
      return h("div", { class: "trace-step" },
        h("span", { class: "trace-step-label" }, `Output: ${item.toolName || "tool"}`),
        h("pre", null, item.text));
    }
    return h("div", { class: "trace-step" }, h("span", { class: "quiet" }, item.text));
  }

  function renderActivityItem(item) {
    const time = formatTime(item.timestamp);
    if (item.kind === "user") {
      return h("div", { class: "helper-item helper-user" },
        h("div", { class: "helper-item-header" },
          h("span", { class: "helper-role-label" }, "You"),
          h("span", null, time)),
        h("p", null, item.text));
    }
    if (item.kind === "assistant") {
      const hasCode = Boolean(item.text && item.text.includes("```"));
      return h("div", { class: "helper-item helper-assistant" },
        h("div", { class: "helper-item-header" },
          h("span", { class: "helper-role-label" }, "Meta AI"),
          h("span", null, time)),
        hMarkdown("div", "helper-markdown", item.text),
        hasCode
          ? h("div", { class: "row", style: "margin-top:4px;" },
              h("button", {
                class: "secondary",
                disabled: Boolean(state.helper && state.helper.busy),
                onClick: () => post({
                  type: "helperMessage",
                  text: "Please inspect the target files using read_file and call propose_template_patch for each file with the exact originalCode and replacementCode so I can apply these diffs directly to the workspace.",
                }),
              }, icon("wrench"), "Convert to Apply Diff"))
          : null);
    }
    if (item.kind === "finish") {
      if (item.patch || (item.detail && item.detail.includes("--- a/"))) {
        return renderPatchCard(item);
      }
      return h("div", { class: "helper-item helper-finish" },
        h("div", { class: "helper-item-header" },
          h("span", { class: "helper-role-label" }, "Outcome"),
          h("span", null, time)),
        hMarkdown("div", "helper-markdown", item.text),
        item.detail ? hMarkdown("div", "quiet helper-markdown", item.detail) : null);
    }
    return null;
  }

  function renderPatchCard(item) {
    const patch = item.patch;
    const patchId = patch ? patch.patchId : (item.timestamp + ":" + (item.text || "").slice(0, 20));
    if (dismissedPatchIds.has(patchId)) {
      return null;
    }
    const isApplied = Boolean(item.patchApplied || (patch && patch.status === "applied"));
    const impact = patch && patch.tokenImpactEstimate ? patch.tokenImpactEstimate : "optimized";
    const diffElements = (item.detail || "").split("\n").map((line) => {
      if (line.startsWith("---") || line.startsWith("+++") || line.startsWith("@@")) {
        return h("div", { class: "diff-line diff-meta" }, line);
      }
      if (line.startsWith("-")) return h("div", { class: "diff-line diff-del" }, line);
      if (line.startsWith("+")) return h("div", { class: "diff-line diff-add" }, line);
      return h("div", { class: "diff-line" }, line);
    });

    return h("div", { class: "helper-item patch-card" + (isApplied ? " patch-applied" : "") },
      h("div", { class: "helper-item-header" },
        h("div", { class: "row", style: "gap:6px;" },
          h("span", { class: "helper-role-label" }, "Proposed Patch"),
          h("span", { class: "patch-file-pill" }, patch ? `${patch.file}:${patch.startLine}-${patch.endLine}` : "Source Template"),
          isApplied ? h("span", { class: "mini-pill" }, "Applied") : h("span", { class: "patch-impact-pill" }, impact)),
        h("span", null, formatTime(item.timestamp))),
      h("p", { style: "font-weight:600;" }, item.text),
      patch && patch.explanation ? h("p", { class: "quiet" }, patch.explanation) : null,
      h("div", { class: "diff-viewer" }, ...diffElements),
      h("div", { class: "spread" },
        isApplied
          ? h("span", { class: "quiet" }, `Applied to ${patch ? patch.file + ":" + patch.startLine : "workspace"}`)
          : h("button", {
              class: "primary",
              disabled: Boolean(state.helper && state.helper.busy),
              onClick: () => post({ type: "applyPatch", patchId: patch ? patch.patchId : undefined, patch }),
            }, icon("check"), "Apply Patch"),
        h("button", {
          class: "ghost",
          onClick: () => { dismissedPatchIds.add(patchId); render(); },
        }, "Dismiss")));
  }

  function composerDock() {
    const isBusy = Boolean(state.helper && state.helper.busy);
    return h("div", { class: "composer-dock" },
      actionsMenuOpen ? renderActionsMenu() : null,
      helperScopeBar(),
      h("div", { class: "helper-input-row" },
        h("button", {
          class: "secondary" + (actionsMenuOpen ? " active" : ""),
          disabled: isBusy,
          onClick: (e) => {
            e.stopPropagation();
            actionsMenuOpen = !actionsMenuOpen;
            render();
          },
          title: "Diagnostic & troubleshooting actions",
        }, icon("bolt"), "Actions"),
        h("textarea", {
          class: "helper-input",
          rows: "1",
          placeholder: "Ask Co-Pilot… (Enter to send)",
          value: helperMessageInput,
          onInput: (e) => {
            helperMessageInput = e.target.value;
            e.target.style.height = "auto";
            e.target.style.height = Math.min(e.target.scrollHeight, 130) + "px";
          },
          onKeyDown: (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submitHelperMessage();
            }
          },
        }),
        h("button", {
          class: "primary",
          disabled: isBusy,
          onClick: submitHelperMessage,
        }, isBusy ? "…" : "Send")));
  }

  function helperScopeBar() {
    if (!state.selected) {
      return null;
    }
    const activeScope = (state.helper && state.helper.activeScope) || { kind: "global", label: "All Context" };
    const isGlobal = activeScope.kind === "global";
    let scopeText = `All Context (~${(state.selected.estimatedTokens || 0).toLocaleString("en-US")}t)`;
    if (activeScope.kind === "section") {
      scopeText = `Section: ${activeScope.label || activeScope.sectionId}`;
    } else if (activeScope.kind === "selection") {
      scopeText = `Selection (${activeScope.charCount || (activeScope.selectedText && activeScope.selectedText.length) || 0} chars)`;
    } else if (activeScope.kind === "compare") {
      scopeText = `Compare vs ${activeScope.compareCaptureId || "pinned"}`;
    }

    return h("div", { class: "helper-scope-bar" },
      h("span", { class: "scope-pill " + (isGlobal ? "scope-pill-global" : "scope-pill-targeted") },
        h("span", { class: "scope-pill-text", title: scopeText }, scopeText),
        !isGlobal
          ? h("button", {
              class: "ghost scope-clear-btn",
              onClick: (e) => { e.stopPropagation(); clearTargetScope(); },
              title: "Clear scope",
            }, icon("close"))
          : null));
  }

  function renderActionsMenu() {
    const hasSelected = Boolean(state.selected);
    const activeScope = state.helper && state.helper.activeScope;
    const actions = [];

    if (hasSelected) {
      actions.push(
        { label: "Detect Contradictions", run: () => post({ type: "quickAction", action: "detect_contradictions", scope: activeScope }) },
        { label: "Optimize & Prune Tokens", run: () => post({ type: "quickAction", action: "optimize_context", scope: activeScope }) },
        { label: "Scan for PII & Secrets", run: () => post({ type: "quickAction", action: "scan_pii", scope: activeScope }) },
        { label: "Explain Model Output", run: () => post({ type: "quickAction", action: "explain_output" }) },
        { label: "Analyze Context Telemetry", run: () => post({ type: "analyzeTelemetry", captureId: state.selected.id }) }
      );
      if (state.compare) {
        actions.push({ label: "Compare Captures", run: () => post({ type: "quickAction", action: "compare_captures" }) });
      }
      if (state.selected.messages.some((m) => m.role !== "assistant" && !m.spans.some((s) => s.kind === "file"))) {
        actions.push({ label: "Attribute Prompt to Source", run: () => post({ type: "attributeMessage", captureId: state.selected.id, messageIndex: 0 }) });
      }
    }

    actions.push(
      { label: "Find Model Address", run: send("findAddress") },
      { label: "Probe Local Services", run: () => post({ type: "helperMessage", text: "Detect active local AI services on standard ports (Ollama, LM Studio, vLLM)." }) },
      { label: "Troubleshoot Connection", run: send("troubleshootConnection") }
    );

    return h("div", { class: "actions-menu" },
      ...actions.map((act) => h("button", {
        class: "ghost actions-menu-item",
        onClick: () => {
          actionsMenuOpen = false;
          act.run();
          render();
        },
      }, act.label)));
  }

  function buildSelectionFloatingBar() {
    if (!activeSelection) {
      return null;
    }
    return h("div", { class: "selection-floating-bar" },
      h("span", { class: "truncate" }, `Selected: "${activeSelection.slice(0, 48)}${activeSelection.length > 48 ? "…" : ""}" (${activeSelection.length} chars)`),
      h("div", { class: "row", style: "gap:4px;flex-shrink:0;" },
        h("button", {
          class: "primary",
          onClick: () => setTargetScope({
            kind: "selection",
            selectedText: activeSelection,
            charCount: activeSelection.length,
            label: `Selection (${activeSelection.length} chars)`,
          }),
        }, icon("chat"), "Ask Co-Pilot"),
        h("button", {
          class: "ghost icon-only",
          onClick: () => {
            activeSelection = "";
            const sel = window.getSelection();
            if (sel) sel.removeAllRanges();
            syncSelectionBar();
          },
          title: "Clear selection",
        }, icon("close"))));
  }

  function syncSelectionBar() {
    document.querySelectorAll(".selection-bar-host").forEach((host) => {
      host.replaceChildren();
      const bar = buildSelectionFloatingBar();
      if (bar) host.append(bar);
    });
  }

  function jumpToSectionFromChat(sectionId) {
    if (!sectionId || !state || !state.selected) return;
    const capture = state.selected;
    const surface = document.body.dataset.surface;

    if (surface === "sidebar" && activeSidebarTab !== "inspector") {
      activeSidebarTab = "inspector";
      saveLayoutState({ activeSidebarTab: "inspector" });
      render();
    } else if (surface === "editor" && isCopilotMaximized) {
      isCopilotMaximized = false;
      saveLayoutState({ isCopilotMaximized: false });
      render();
    }

    const sec = (capture.sections || []).find((s) => s.sectionId === sectionId);
    let messageIndex = sec ? sec.messageIndex : undefined;
    if (messageIndex === undefined) {
      const m = sectionId.match(/^(?:msg|history)-(\d+)/);
      if (m) messageIndex = parseInt(m[1], 10);
    }

    setTimeout(() => scrollToSectionOrMessage(capture.id, messageIndex, sectionId), 60);
  }

  function scrollToSectionOrMessage(captureId, messageIndex, sectionId) {
    if (sectionId) {
      const el = document.getElementById("section-" + captureId + "-" + sectionId)
        || (sectionId.includes("-tool-") ? document.getElementById("section-" + captureId + "-tools") : null);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("highlight-pulse");
        setTimeout(() => el.classList.remove("highlight-pulse"), 1800);
        return;
      }
    }
    if (messageIndex !== undefined && messageIndex !== null) {
      const el = document.getElementById("message-" + captureId + "-" + messageIndex);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("highlight-pulse");
        setTimeout(() => el.classList.remove("highlight-pulse"), 1800);
      }
    }
  }

  function hasActiveTextSelection() {
    const sel = window.getSelection();
    return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
  }

  function isSameTargetScope(current, next) {
    if (!current || !next || current.kind !== next.kind) return false;
    if (current.kind === "selection") return current.selectedText === next.selectedText;
    if (current.kind === "section") {
      if (current.sectionId && next.sectionId) return current.sectionId === next.sectionId;
      return current.messageIndex === next.messageIndex && current.label === next.label;
    }
    return false;
  }

  function sectionScopeMatches(activeScope, sectionId, aliases) {
    if (!activeScope || activeScope.kind !== "section" || !activeScope.sectionId) return false;
    if (activeScope.sectionId === sectionId) return true;
    return Boolean(aliases && aliases.includes(activeScope.sectionId));
  }

  function clearTargetScope() {
    if (!state.helper) state.helper = {};
    state.helper.activeScope = { kind: "global", label: "All Context" };
    render();
    post({ type: "clearScope" });
  }

  function setTargetScope(scope) {
    if (!scope || hasActiveTextSelection()) return;
    const current = state.helper && state.helper.activeScope;
    if (current && isSameTargetScope(current, scope)) {
      clearTargetScope();
      return;
    }
    if (!state.helper) state.helper = {};
    state.helper.activeScope = scope;

    const surface = document.body.dataset.surface;
    if (surface === "sidebar") {
      activeSidebarTab = "copilot";
      saveLayoutState({ activeSidebarTab: "copilot" });
    } else if (!isCopilotOpen) {
      isCopilotOpen = true;
      saveLayoutState({ isCopilotOpen: true });
    }
    render();
    post({ type: "setScope", scope });
    setTimeout(() => {
      const input = document.querySelector(".helper-input");
      if (input) {
        input.placeholder = `Ask about ${scope.label}…`;
        input.focus();
      }
    }, 40);
  }

  function scopeHeaderClick(scope) {
    return (e) => {
      if (e && e.target && e.target.closest && e.target.closest("button")) return;
      setTargetScope(scope);
    };
  }

  function submitHelperMessage() {
    const text = helperMessageInput.trim();
    if (!text) return;
    post({ type: "helperMessage", text });
    helperMessageInput = "";
    render();
  }

  function countPendingPatches(activity) {
    if (!Array.isArray(activity)) return 0;
    const seen = new Set();
    for (const item of activity) {
      if (!item || !item.patch || item.patchApplied) continue;
      const id = item.patch.patchId;
      if (id && !dismissedPatchIds.has(id)) seen.add(id);
    }
    return seen.size;
  }

  function helperChoiceLabel(modelId) {
    if (!state.helper || !state.helper.choices) return modelId;
    const choice = state.helper.choices.find((c) => c.id === modelId);
    return choice ? choice.label : modelId;
  }

  function saveHelper() {
    post({ type: "saveHelper", model: helperChoice || "", apiKey: helperKey });
    helperKey = "";
  }

  function spanClass(span) {
    if (span.source === "attributed") return "attributed";
    if (span.source === "reported") return "reported";
    if (span.kind === "runtime") return "runtime";
    return "file";
  }

  function originLabel(span) {
    if (span.source === "attributed") return "AI Attributed";
    if (span.source === "reported") return "App Marked";
    if (span.kind === "runtime") return "Runtime";
    return "Template File";
  }

  function shortFileLabel(span) {
    if (!span.file) return "";
    const linePart = span.startLine
      ? ":" + span.startLine + (span.endLine && span.endLine !== span.startLine ? "-" + span.endLine : "")
      : "";
    return span.file + linePart;
  }

  function openSpan(capture, span) {
    post({ type: "openSpan", captureId: capture.id, spanId: span.id });
    renderKeepingSection("span-" + capture.id + ":" + span.id);
  }

  function focusSpan(capture, id) {
    const key = capture.id + ":" + id;
    const el = document.getElementById("span-" + key)
      || document.querySelector('[data-span-id="' + key + '"]');
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("highlight-pulse");
      setTimeout(() => el.classList.remove("highlight-pulse"), 1800);
    }
  }

  function attributeMessage(captureId, messageIndex, content) {
    attributingMessage = captureId + ":" + messageIndex;
    renderKeepingSection("message-" + captureId + "-" + messageIndex);
    post({ type: "attributeMessage", captureId, messageIndex, content });
  }

  function attributeSubSpan(captureId, messageIndex, spanId, content) {
    attributingMessage = captureId + ":" + messageIndex + ":" + spanId;
    renderKeepingSection("span-" + captureId + ":" + spanId);
    post({ type: "attributeMessage", captureId, messageIndex, content });
  }

  function exactHelp() {
    const url = (state.recorder.url || "http://127.0.0.1:47321") + "/context-tracker/v1/spans";
    return h("details", { class: "help" },
      h("summary", null, "Mark exact lines from your app"),
      h("p", { style: "margin-top:6px;" }, `Send an x-context-tracker-id header on the model request and POST the quote and file lines to ${url}.`),
      h("pre", null, SPAN_EXAMPLE));
  }

  function flatten(capture) {
    const spans = [];
    (capture.messages || []).forEach((message) => {
      (message.spans || []).forEach((span) => spans.push(span));
    });
    return spans;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sanitizeMarkdownHref(raw) {
    const href = String(raw).trim();
    if (/^(https?:|mailto:|#)/i.test(href)) return escapeHtml(href);
    return "#";
  }

  function formatSectionJump(sectionId, displayLabel) {
    const cleanId = escapeHtml(sectionId.trim());
    const label = displayLabel ? escapeHtml(displayLabel.trim()) : cleanId;
    return `<button type="button" class="section-jump-link" data-section-id="${cleanId}" title="Jump to ${cleanId}"><code>${label}</code> ↗</button>`;
  }

  function isSectionIdPattern(str) {
    return Boolean(str && /^(?:msg-\d+(?:-[a-zA-Z0-9_-]+)*|history-\d+-\d+)$/.test(str.trim()));
  }

  function linkifyBareSectionIds(html) {
    return html.split(/(<[^>]+>)/g).map((part) => (
      part.startsWith("<")
        ? part
        : part.replace(/\b(msg-\d+(?:-[a-zA-Z0-9_-]+)*|history-\d+-\d+)\b/g, (_, id) => formatSectionJump(id))
    )).join("");
  }

  function renderInlineMarkdown(escaped) {
    let res = escaped;
    res = res.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => `<a href="${sanitizeMarkdownHref(url)}">${label}</a>`);
    res = res.replace(/\[(?:Section\s*(?:#\d+[:\s]*)?)?(msg-\d+(?:-[a-zA-Z0-9_-]+)*|history-\d+-\d+)\]/g, (_, id) => formatSectionJump(id));
    res = res.replace(/`([^`\n]+)`/g, (_, code) => (isSectionIdPattern(code) ? formatSectionJump(code) : `<code>${code}</code>`));
    res = res.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");
    return linkifyBareSectionIds(res);
  }

  function renderMarkdown(source) {
    if (source == null || source === "") return "";
    const fences = [];
    let src = String(source).replace(/\r\n/g, "\n");
    src = src.replace(/```([^\n]*)\n([\s\S]*?)```/g, (_, _info, body) => {
      const id = fences.length;
      fences.push(escapeHtml(body.replace(/\n$/, "")));
      return `\n\x00FENCE${id}\x00\n`;
    });

    const out = [];
    let inUl = false;
    let inOl = false;
    function closeLists() {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (inOl) { out.push("</ol>"); inOl = false; }
    }

    for (const line of src.split("\n")) {
      const fenceMatch = line.match(/^\x00FENCE(\d+)\x00$/);
      if (fenceMatch) {
        closeLists();
        out.push(`<pre><code>${fences[Number(fenceMatch[1])]}</code></pre>`);
        continue;
      }
      const trimmed = line.trim();
      if (!trimmed) { closeLists(); continue; }
      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        closeLists();
        const lvl = hMatch[1].length;
        out.push(`<h${lvl}>${renderInlineMarkdown(escapeHtml(hMatch[2]))}</h${lvl}>`);
        continue;
      }
      const ul = trimmed.match(/^[-*+]\s+(.+)$/);
      if (ul) {
        if (inOl) { out.push("</ol>"); inOl = false; }
        if (!inUl) { out.push("<ul>"); inUl = true; }
        out.push(`<li>${renderInlineMarkdown(escapeHtml(ul[1]))}</li>`);
        continue;
      }
      const ol = trimmed.match(/^\d+\.\s+(.+)$/);
      if (ol) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (!inOl) { out.push("<ol>"); inOl = true; }
        out.push(`<li>${renderInlineMarkdown(escapeHtml(ol[1]))}</li>`);
        continue;
      }
      closeLists();
      out.push(`<p>${renderInlineMarkdown(escapeHtml(line))}</p>`);
    }
    closeLists();
    return out.join("");
  }

  function hMarkdown(tag, className, markdownSource) {
    const node = h(tag, { class: className });
    node.innerHTML = renderMarkdown(markdownSource);
    return node;
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function send(type) {
    return () => post({ type });
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => undefined);
    }
    post({ type: "copyText", text });
  }

  function post(message) {
    vscode.postMessage(message);
  }

  function h(tag, props) {
    const node = document.createElement(tag);
    const children = Array.prototype.slice.call(arguments, 2);
    if (props) {
      Object.keys(props).forEach((key) => {
        const value = props[key];
        if (value == null || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "style") node.setAttribute("style", value);
        else if (key === "checked" && tag === "input") node.checked = true;
        else if (key === "value" && (tag === "input" || tag === "textarea")) node.value = value;
        else if (key === "selected" && tag === "option") node.selected = true;
        else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
        else node.setAttribute(key, String(value));
      });
    }
    children.flat().forEach((child) => {
      if (child == null || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }
})();
