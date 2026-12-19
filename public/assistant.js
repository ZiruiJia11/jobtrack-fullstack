// Ask JobTrack and JD Match. Loaded only when AI_ASSISTANT_ENABLED is "true".
// Uses these globals from app.js: apiRequest, applications, currentUser,
// activeDataUserId, isCurrentAdmin, openDetails and showToast.
// All text is set with textContent, so answers and saved values cannot add HTML.
/* global apiRequest, applications, currentUser, activeDataUserId, isCurrentAdmin, openDetails, showToast */
(() => {
  const MAX_HISTORY = 6;
  const MAX_HISTORY_TEXT = 4_000;
  const EXAMPLES = [
    "Which applications need a follow-up this week?",
    "How many applications are at each status?",
    "Which applications have gone quiet?",
  ];
  const MATCH_LABELS = { strong: "Strong", partial: "Partial", none: "Not shown in CV", unverified: "Unverified" };

  let history = [];
  let userId = "";
  let busy = false;

  function el(tag, props = {}, ...children) {
    const { data, aria, on, ...rest } = props;
    const node = Object.assign(document.createElement(tag), rest);
    for (const [key, value] of Object.entries(data || {})) node.dataset[key] = value;
    for (const [key, value] of Object.entries(aria || {})) node.setAttribute(`aria-${key}`, value);
    for (const [key, handler] of Object.entries(on || {})) node.addEventListener(key, handler);
    node.append(...children.filter((child) => child !== null && child !== undefined));
    return node;
  }

  // --- Feedback -------------------------------------------------------------
  function feedbackRow(eventId) {
    if (!eventId) return null;
    const note = el("span", { className: "assistant-note", role: "status" });
    const comment = el("input", { type: "text", maxLength: 500, placeholder: "What was wrong or useful? (optional)" });
    const commentForm = el("form", { className: "assistant-comment hidden" }, comment, el("button", { className: "secondary compact", type: "submit", textContent: "Send" }));
    comment.setAttribute("aria-label", "Feedback comment");
    let rating = 0;

    async function send() {
      try {
        await apiRequest("/api/assistant/feedback", {
          method: "POST",
          body: JSON.stringify({ eventId, rating, comment: comment.value }),
        });
        note.textContent = "Thanks, saved.";
        return true;
      } catch (error) {
        note.textContent = error.message;
        return false;
      }
    }
    const thumb = (value, icon, label) =>
      el("button", {
        className: "assistant-thumb", type: "button", textContent: icon, title: label, aria: { label, pressed: "false" },
        on: {
          click: async (event) => {
            rating = value;
            for (const button of buttons) button.setAttribute("aria-pressed", String(button === event.currentTarget));
            commentForm.classList.remove("hidden");
            await send();
          },
        },
      });
    const buttons = [thumb(1, "👍", "Good answer"), thumb(-1, "👎", "Bad answer")];
    commentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (await send()) commentForm.classList.add("hidden");
    });
    return el("div", { className: "assistant-feedback" }, ...buttons, note, commentForm);
  }

  // --- Ask JobTrack ---------------------------------------------------------
  function openApplication(citation) {
    const app = activeDataUserId === currentUser?.id && applications.find((item) => item.id === citation.id);
    if (app) openDetails(app);
    else showToast("That application is not in the current view. Refresh the page and try again.");
  }

  function citationLabel({ company, role, status, appliedDate }) {
    return `${company}, ${role} (${appliedDate ? `applied ${appliedDate}` : status})`;
  }

  // Turns [1] into a button that opens the cited application.
  function answerNodes(answer, citations) {
    return answer.split(/(\[\d+\])/).map((part) => {
      const number = Number(part.match(/^\[(\d+)\]$/)?.[1]);
      const citation = citations.find((item) => item.number === number);
      if (!citation) return part;
      return el("button", {
        className: "assistant-ref", type: "button", textContent: String(number), title: citationLabel(citation),
        aria: { label: `Open ${citationLabel(citation)}` },
        on: { click: () => openApplication(citation) },
      });
    });
  }

  function addMessage(role, ...children) {
    const message = el("div", { className: `assistant-message assistant-${role}` }, ...children);
    log.append(message);
    message.scrollIntoView({ block: "nearest" });
    return message;
  }

  function showAnswer(result) {
    const sources = result.citations.length
      ? el(
          "details",
          { className: "assistant-sources", open: result.citations.length <= 5 },
          el("summary", { textContent: `Cited rows (${result.citations.length})` }),
          el("ol", {}, ...result.citations.map((citation) =>
            el("li", {}, el("button", {
              className: "link-button", type: "button", textContent: citationLabel(citation),
              on: { click: () => openApplication(citation) },
            })),
          )),
        )
      : null;
    addMessage(
      "answer",
      el("div", { className: "assistant-text" }, ...answerNodes(result.answer, result.citations)),
      ...result.warnings.map((warning) => el("p", { className: "assistant-warning", textContent: `Check this: ${warning}` })),
      sources,
      feedbackRow(result.eventId),
    );
  }

  async function ask(question) {
    if (busy || !question) return;
    const askedBy = userId;
    setBusy(true);
    intro.classList.add("hidden");
    addMessage("question", question);
    questionInput.value = "";
    const pending = addMessage("pending", "Checking your applications…");
    try {
      const result = await apiRequest("/api/assistant/ask", { method: "POST", body: JSON.stringify({ question, history }) });
      if (askedBy !== userId) return; // Signed out or switched account while waiting.
      showAnswer(result);
      history = [...history, { role: "user", text: question }, { role: "assistant", text: result.answer.slice(0, MAX_HISTORY_TEXT) || "-" }].slice(-MAX_HISTORY);
    } catch (error) {
      if (askedBy !== userId) return;
      addMessage("error", error.message);
      questionInput.value = question;
    } finally {
      pending.remove();
      setBusy(false);
    }
  }

  const log = el("div", { className: "assistant-log", role: "log", aria: { live: "polite", label: "Conversation" } });
  const intro = el(
    "div",
    { className: "assistant-intro" },
    el("p", { textContent: "Ask about your own applications. The assistant can read them but cannot change anything." }),
    ...EXAMPLES.map((text) => el("button", { className: "secondary", type: "button", textContent: text, on: { click: () => ask(text) } })),
  );
  const questionInput = el("textarea", { rows: 2, maxLength: 1000, required: true, placeholder: "Have I applied to this company before?" });
  questionInput.setAttribute("aria-label", "Your question");
  questionInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      askForm.requestSubmit();
    }
  });
  const askButton = el("button", { className: "primary", type: "submit", textContent: "Ask" });
  const askForm = el("form", { className: "assistant-form" }, questionInput, askButton);
  askForm.addEventListener("submit", (event) => {
    event.preventDefault();
    ask(questionInput.value.trim());
  });
  const askView = el("section", { className: "assistant-view", id: "assistantAsk", role: "tabpanel", aria: { label: "Ask JobTrack" } }, el("div", { className: "assistant-scroll" }, intro, log), askForm);

  // --- JD Match -------------------------------------------------------------
  function quoteNode({ quote, verified }) {
    return el(
      "blockquote",
      { className: verified ? "" : "assistant-unverified" },
      `“${quote}”`,
      verified ? null : el("strong", { textContent: " Unverified: not an exact quote from the source." }),
    );
  }

  const section = (title, ...children) => el("section", { className: "assistant-section" }, el("h3", { textContent: title }), ...children);
  const list = (items) => el("ul", {}, ...items.map((item) => el("li", { textContent: item })));

  function requirementNode(item) {
    return el(
      "li",
      {},
      el("div", { className: "assistant-requirement" }, el("strong", { textContent: item.requirement }), el("span", { className: `assistant-match assistant-match-${item.match}`, textContent: MATCH_LABELS[item.match] })),
      el("div", { className: "assistant-label", textContent: "Job description" }),
      quoteNode(item.jdQuote),
      item.evidence.length ? el("div", { className: "assistant-label", textContent: "Your CV" }) : null,
      ...item.evidence.map(quoteNode),
    );
  }

  function showReport({ report, eventId }) {
    if (!report.usable) {
      jdResult.replaceChildren(el("p", { className: "assistant-warning", textContent: `This could not be analysed. ${report.unusableReason}` }));
      return;
    }
    const group = (priority) => report.requirements.filter((item) => item.priority === priority);
    const requirements = (title, items) => (items.length ? section(title, el("ul", { className: "assistant-requirements" }, ...items.map(requirementNode))) : null);
    const { checked, failed } = report.grounding;
    jdResult.replaceChildren(
      ...[
        el("p", {
          className: failed ? "assistant-warning" : "assistant-note",
          textContent: failed
            ? `Quotes that are not exact copies of the source: ${failed} of ${checked}. They are marked unverified.`
            : `All ${checked} quotes were found word for word in the source text.`,
        }),
        requirements("Must have", group("must_have")),
        requirements("Nice to have", group("nice_to_have")),
        section("Gaps: not shown in your CV", report.gaps.length ? list(report.gaps) : el("p", { textContent: "None found." })),
        section("Do not claim", report.doNotClaim.length ? list(report.doNotClaim) : el("p", { textContent: "Nothing listed." })),
        report.talkingPoints.length
          ? section("Talking points", el("ul", {}, ...report.talkingPoints.map((item) => el("li", {}, el("span", { textContent: item.point }), quoteNode(item.evidence)))))
          : null,
        feedbackRow(eventId),
      ].filter(Boolean),
    );
  }

  const jdInput = el("textarea", { rows: 6, minLength: 80, maxLength: 20000, required: true, placeholder: "Paste the job description here…" });
  const cvInput = el("textarea", { rows: 5, minLength: 80, maxLength: 50000, placeholder: "Leave empty to use your saved CV profile" });
  const cvDetails = el("details", {}, el("summary", { textContent: "Use different CV text" }), el("label", {}, "CV text, used once and not saved", cvInput));
  const jdButton = el("button", { className: "primary", type: "submit", textContent: "Compare with my CV" });
  const jdResult = el("div", { className: "assistant-report", aria: { live: "polite" } });
  const jdForm = el("form", { className: "assistant-jd-form" }, el("label", {}, "Job description", jdInput), cvDetails, jdButton);
  jdForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const askedBy = userId;
    setBusy(true);
    jdResult.replaceChildren(el("p", { className: "assistant-note", textContent: "Comparing. This can take up to a minute…" }));
    try {
      const cvText = cvInput.value.trim();
      const payload = await apiRequest("/api/assistant/jd-match", {
        method: "POST",
        body: JSON.stringify({ jobDescription: jdInput.value, ...(cvText ? { cvText } : {}) }),
      });
      if (askedBy === userId) showReport(payload);
    } catch (error) {
      if (askedBy !== userId) return;
      if (/saved CV/.test(error.message)) cvDetails.open = true;
      jdResult.replaceChildren(el("p", { className: "assistant-warning", textContent: error.message }));
    } finally {
      setBusy(false);
    }
  });
  const jdView = el("section", { className: "assistant-view hidden", id: "assistantJd", role: "tabpanel", aria: { label: "JD Match" } }, el("div", { className: "assistant-scroll" }, jdForm, jdResult));

  // --- Panel ----------------------------------------------------------------
  function setBusy(value) {
    busy = value;
    askButton.disabled = value;
    jdButton.disabled = value;
  }

  const tab = (label, view) =>
    el("button", { type: "button", role: "tab", textContent: label, aria: { controls: view.id, selected: String(view === askView) }, on: { click: () => selectView(view) } });
  const tabs = new Map([[askView, tab("Ask JobTrack", askView)], [jdView, tab("JD Match", jdView)]]);
  function selectView(selected) {
    for (const [view, button] of tabs) {
      view.classList.toggle("hidden", view !== selected);
      button.setAttribute("aria-selected", String(view === selected));
    }
  }

  const otherUserNote = el("p", { className: "assistant-warning hidden", textContent: "Answers cover your own applications, not the user you are viewing." });
  const adminLink = el("a", { className: "hidden", href: "/admin/ai-quality", textContent: "Quality report" });
  const closeButton = el("button", { className: "icon-button", type: "button", textContent: "×", aria: { label: "Close assistant" }, on: { click: () => setOpen(false) } });
  const panel = el(
    "aside",
    { className: "assistant-panel hidden", id: "assistantPanel", role: "dialog", aria: { label: "AI assistant" } },
    el("div", { className: "assistant-head" }, el("div", { className: "assistant-tabs", role: "tablist" }, ...tabs.values()), closeButton),
    otherUserNote,
    askView,
    jdView,
    el("p", { className: "assistant-footer" }, "AI can make mistakes. Check the cited rows. Questions are saved without emails or phone numbers to review quality. ", adminLink),
  );
  const launcher = el("button", {
    className: "primary assistant-launcher hidden", type: "button", textContent: "Ask JobTrack",
    aria: { expanded: "false", controls: panel.id }, on: { click: () => setOpen(true) },
  });

  function setOpen(open) {
    panel.classList.toggle("hidden", !open);
    launcher.classList.toggle("hidden", open);
    launcher.setAttribute("aria-expanded", String(open));
    if (open) {
      otherUserNote.classList.toggle("hidden", activeDataUserId === currentUser?.id);
      adminLink.classList.toggle("hidden", !isCurrentAdmin());
      (jdView.classList.contains("hidden") ? questionInput : jdInput).focus();
    } else {
      launcher.focus();
    }
  }
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });

  // Shown only while signed in. Nothing is kept when the account changes.
  function syncSession() {
    const shell = document.querySelector("#appShell");
    const nextUser = shell.classList.contains("app-locked") ? "" : currentUser?.id || "";
    if (nextUser === userId) return;
    userId = nextUser;
    history = [];
    log.replaceChildren();
    jdResult.replaceChildren();
    askForm.reset();
    jdForm.reset();
    intro.classList.remove("hidden");
    panel.classList.add("hidden");
    launcher.classList.toggle("hidden", !userId);
  }

  function start() {
    // app.js may still be loading: Next.js does not promise script order.
    if (typeof apiRequest !== "function") {
      setTimeout(start, 50);
      return;
    }
    document.head.append(el("link", { rel: "stylesheet", href: "/assistant.css" }));
    document.body.append(launcher, panel);
    new MutationObserver(syncSession).observe(document.querySelector("#appShell"), { attributes: true, attributeFilter: ["class"] });
    // The account name changes when one user signs in straight after another.
    new MutationObserver(syncSession).observe(document.querySelector("#userChip"), { childList: true });
    syncSession();
  }
  start();
})();
