(() => {
  const STORAGE_KEY = "revisor-draft-v1";
  const $ = (selector) => document.querySelector(selector);
  const intro = $("#intro");
  const workspace = $("#workspace");
  const sourceInput = $("#sourceInput");
  const segmentsEl = $("#segments");
  let segments = [];
  let activeSegmentId = null;
  let documents = [];
  let currentDocumentId = null;
  let saveTimer;
  let toastTimer;
  let pendingDeleteId = null;
  let pendingDeleteTimer;

  function saveLibrary() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ documents, activeDocumentId: currentDocumentId }));
    $("#documentCount").textContent = String(documents.length);
  }

  function persistNow() {
    clearTimeout(saveTimer);
    if (!currentDocumentId) return;
    const active = documents.find((document) => document.id === currentDocumentId);
    if (!active) return;
    active.segments = segments;
    active.updatedAt = new Date().toISOString();
    saveLibrary();
    $("#saveStatus").textContent = "Salvo neste navegador";
    renderDocumentList();
  }

  function persist() {
    if (!currentDocumentId) return;
    clearTimeout(saveTimer);
    $("#saveStatus").textContent = "Salvando…";
    saveTimer = setTimeout(persistNow, 250);
  }

  function announce(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
  }

  function splitSentences(text) {
    const value = String(text || "").trim();
    if (!value) return [];
    if (typeof Intl.Segmenter === "function") {
      return [...new Intl.Segmenter("pt-BR", { granularity: "sentence" }).segment(value)]
        .map((item) => item.segment.trim()).filter(Boolean);
    }
    return (value.match(/[^.!?]+(?:[.!?]+["'”’)]*)?|[.!?]+/g) || []).map((part) => part.trim()).filter(Boolean);
  }

  function joinSegmentText(first, second) {
    return [first, second].map((value) => String(value || "").trim()).filter(Boolean).join(" ");
  }

  function splitSegmentIntoSentences(segment) {
    const originalParts = splitSentences(segment.original);
    if (originalParts.length < 2) {
      announce("Este trecho não tem mais de uma frase para dividir.");
      return;
    }
    const revisedText = String(segment.revised || "").trim();
    const revisedParts = revisedText ? splitSentences(revisedText) : originalParts;
    if (revisedText && revisedText !== String(segment.original || "").trim() && revisedParts.length !== originalParts.length) {
      announce("A versão revisada tem outra quantidade de frases. Ajuste-a antes de dividir para manter o alinhamento.");
      return;
    }
    const position = segments.findIndex((item) => item.id === segment.id);
    if (position < 0) return;
    const pieces = originalParts.map((original, index) => makeSegment(
      original,
      index === 0 ? segment.comments : "",
      revisedParts[index] || ""
    ));
    segments.splice(position, 1, ...pieces);
    activeSegmentId = pieces[0].id;
    render();
    persist();
    announce(`Trecho dividido em ${pieces.length} frases.`);
  }

  function splitSegmentAtSelection(segment, originalTextarea) {
    const original = String(segment.original || "");
    const revised = String(segment.revised || "");
    const start = originalTextarea.selectionStart;
    const end = originalTextarea.selectionEnd;
    const originalLeft = original.slice(0, end).trim();
    const originalRight = original.slice(end).trim();
    if (!originalLeft || !originalRight) {
      announce("Posicione o cursor entre as duas partes que quer separar.");
      return;
    }

    let revisedLeft;
    let revisedRight;
    if (!revised || revised.trim() === original.trim()) {
      revisedLeft = revised ? revised.slice(0, end).trim() : originalLeft;
      revisedRight = revised ? revised.slice(end).trim() : originalRight;
    } else if (end > start) {
      const marker = original.slice(start, end);
      const markerAt = revised.indexOf(marker);
      if (!marker.trim() || markerAt < 0 || revised.indexOf(marker, markerAt + marker.length) >= 0) {
        announce("Na versão revisada, selecione um trecho curto que apareça uma única vez para localizar a divisão.");
        return;
      }
      revisedLeft = revised.slice(0, markerAt + marker.length).trim();
      revisedRight = revised.slice(markerAt + marker.length).trim();
      if (!revisedLeft || !revisedRight) {
        announce("Selecione um ponto que deixe texto dos dois lados na versão revisada.");
        return;
      }
    } else {
      announce("Como a revisão já mudou, selecione um trecho curto que apareça também nela para localizar a divisão.");
      return;
    }

    const position = segments.findIndex((item) => item.id === segment.id);
    if (position < 0) return;
    const pieces = [
      makeSegment(originalLeft, segment.comments, revisedLeft),
      makeSegment(originalRight, "", revisedRight),
    ];
    segments.splice(position, 1, ...pieces);
    activeSegmentId = pieces[0].id;
    render();
    persist();
    announce("Trecho dividido no ponto selecionado.");
  }

  function mergeWithPrevious(index) {
    if (index < 1) return;
    const previous = segments[index - 1];
    const current = segments[index];
    const firstOriginal = previous.original;
    const secondOriginal = current.original;
    previous.original = joinSegmentText(firstOriginal, secondOriginal);
    previous.comments = joinSegmentText(previous.comments, current.comments);
    previous.revised = joinSegmentText(previous.revised || firstOriginal, current.revised || secondOriginal);
    segments.splice(index, 1);
    activeSegmentId = previous.id;
    render();
    persist();
    announce("Trechos unidos.");
  }

  function updateCount() {
    const count = segments.length;
    $("#segmentCount").textContent = `${count} ${count === 1 ? "segmento" : "segmentos"}`;
  }

  function makeSegment(original = "", comments = "", revised = "") {
    return { id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`, original, comments, revised };
  }

  function makeId() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function renderDocumentList() {
    const list = $("#documentList");
    if (!list) return;
    list.replaceChildren();
    $("#documentCount").textContent = String(documents.length);
    if (!documents.length) {
      const empty = document.createElement("p");
      empty.className = "empty-documents";
      empty.textContent = "Seus textos salvos aparecerão aqui.";
      list.append(empty);
      return;
    }
    [...documents].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).forEach((savedDocument) => {
      const row = document.createElement("article");
      row.className = `document-entry${savedDocument.id === currentDocumentId ? " is-active" : ""}`;
      const open = document.createElement("button");
      open.className = "document-open";
      open.type = "button";
      const title = document.createElement("strong");
      title.textContent = savedDocument.title || "Texto sem título";
      const detail = document.createElement("small");
      const count = savedDocument.segments?.length || 0;
      const updated = savedDocument.updatedAt ? new Date(savedDocument.updatedAt).toLocaleDateString("pt-BR") : "agora";
      detail.textContent = `${count} ${count === 1 ? "segmento" : "segmentos"} · ${updated}`;
      open.append(title, detail);
      open.addEventListener("click", () => openDocument(savedDocument.id));
      const tools = document.createElement("div");
      tools.className = "document-tools";
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "document-tool";
      rename.textContent = "Renomear";
      rename.addEventListener("click", () => renameDocument(savedDocument.id));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "document-tool document-delete";
      remove.textContent = pendingDeleteId === savedDocument.id ? "Confirmar exclusão" : "Apagar";
      remove.addEventListener("click", () => deleteDocument(savedDocument.id));
      tools.append(rename, remove);
      row.append(open, tools);
      list.append(row);
    });
  }

  function openDocument(id) {
    persistNow();
    const document = documents.find((item) => item.id === id);
    if (!document) return;
    currentDocumentId = document.id;
    segments = document.segments || [];
    sourceInput.value = segments.map((segment) => segment.original).join("\n\n");
    $("#documentsDialog").close();
    showWorkspace();
    saveLibrary();
    $("#saveStatus").textContent = "Salvo neste navegador";
    renderDocumentList();
  }

  function startNewDocument() {
    persistNow();
    currentDocumentId = null;
    segments = [];
    sourceInput.value = "";
    $("#documentsDialog").close();
    workspace.classList.add("hidden");
    intro.classList.remove("hidden");
    renderDocumentList();
    window.scrollTo({ top: 0, behavior: "smooth" });
    sourceInput.focus();
  }

  function renameDocument(id) {
    const document = documents.find((item) => item.id === id);
    if (!document) return;
    const name = window.prompt("Nome deste texto:", document.title || "Texto sem título");
    if (name === null || !name.trim()) return;
    document.title = name.trim().slice(0, 80);
    document.updatedAt = new Date().toISOString();
    saveLibrary();
    renderDocumentList();
  }

  function deleteDocument(id) {
    if (pendingDeleteId !== id) {
      pendingDeleteId = id;
      renderDocumentList();
      announce("Clique em “Confirmar exclusão” para apagar este texto.");
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = setTimeout(() => { pendingDeleteId = null; renderDocumentList(); }, 5000);
      return;
    }
    clearTimeout(pendingDeleteTimer);
    pendingDeleteId = null;
    documents = documents.filter((document) => document.id !== id);
    if (currentDocumentId === id) {
      currentDocumentId = null;
      segments = [];
      sourceInput.value = "";
      workspace.classList.add("hidden");
      intro.classList.remove("hidden");
    }
    saveLibrary();
    renderDocumentList();
    announce("Texto apagado.");
  }

  // API mínima para salvar decisões de revisão junto ao documento ativo.
  window.revisorCorrectionStore = {
    getIgnored(segmentId) {
      const segment = segments.find((item) => item.id === segmentId);
      return Array.isArray(segment?.ignoredCorrections) ? segment.ignoredCorrections : [];
    },
    setIgnored(segmentId, ignored) {
      const segment = segments.find((item) => item.id === segmentId);
      if (!segment) return;
      segment.ignoredCorrections = ignored;
      persist();
    },
  };

  function setActiveSegment(id) {
    activeSegmentId = id;
    segmentsEl.classList.toggle("has-active-segment", Boolean(id));
    segmentsEl.querySelectorAll(".segment-row").forEach((row) => {
      row.classList.toggle("is-selected", row.dataset.id === id);
    });
  }

  function render() {
    segmentsEl.replaceChildren();
    segments.forEach((segment, index) => {
      const row = document.createElement("article");
      row.className = "segment-row";
      row.dataset.id = segment.id;
      let originalTextarea;
      const cells = [
        ["original", "Original", segment.original, "Trecho original"],
        ["comments", "Comentários", segment.comments, "Anote o que precisa mudar…"],
        ["revised", "Texto revisado", segment.revised, "Escreva a versão revisada…"],
      ];
      cells.forEach(([key, label, value, placeholder]) => {
        const cell = document.createElement("div");
        cell.className = `segment-cell ${key}`;
        const caption = document.createElement("p");
        caption.className = "cell-label";
        caption.textContent = `${String(index + 1).padStart(2, "0")} · ${label}`;
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.placeholder = placeholder;
        // O navegador fornece as sugestões; regras próprias serão tratadas separadamente.
        textarea.lang = "pt-BR";
        textarea.spellcheck = false; // A revisão é feita pelo próprio Revisor, não pelo navegador.
        if (key === "original") {
          textarea.readOnly = true;
          originalTextarea = textarea;
        }
        textarea.setAttribute("aria-label", `${label}, segmento ${index + 1}`);
        textarea.rows = Math.max(3, Math.min(8, Math.ceil((value.length || 55) / 48)));
        textarea.addEventListener("input", () => {
          segment[key] = textarea.value;
          textarea.rows = Math.max(3, Math.min(8, Math.ceil((textarea.value.length || 55) / 48)));
          persist();
        });
        cell.append(caption, textarea);
        row.append(cell);
      });
      const remove = document.createElement("button");
      remove.className = "remove-segment";
      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Remover segmento";
      remove.setAttribute("aria-label", `Remover segmento ${index + 1}`);
      remove.addEventListener("click", () => {
        segments = segments.filter((item) => item.id !== segment.id);
        if (activeSegmentId === segment.id) {
          activeSegmentId = segments[Math.min(index, segments.length - 1)]?.id || null;
        }
        render();
        persist();
      });
      const actions = document.createElement("div");
      actions.className = "segment-actions";
      const split = document.createElement("button");
      split.type = "button";
      split.className = "segment-action";
      split.textContent = "Dividir no ponto selecionado";
      split.title = "Posicione o cursor entre as partes no texto original. Se o texto revisado mudou, selecione um trecho correspondente.";
      split.setAttribute("aria-label", `Dividir segmento ${index + 1} no ponto selecionado`);
      split.addEventListener("click", () => splitSegmentAtSelection(segment, originalTextarea));
      actions.append(split);
      const splitSentencesButton = document.createElement("button");
      splitSentencesButton.type = "button";
      splitSentencesButton.className = "segment-action";
      splitSentencesButton.textContent = "Dividir em frases";
      splitSentencesButton.addEventListener("click", () => splitSegmentIntoSentences(segment));
      actions.append(splitSentencesButton);
      if (index > 0) {
        const merge = document.createElement("button");
        merge.type = "button";
        merge.className = "segment-action";
        merge.textContent = "Unir com o anterior";
        merge.addEventListener("click", () => mergeWithPrevious(index));
        actions.append(merge);
      }
      row.append(actions, remove);
      segmentsEl.append(row);
    });
    updateCount();
    setActiveSegment(segments.some((segment) => segment.id === activeSegmentId) ? activeSegmentId : null);
  }

  function showWorkspace() {
    activeSegmentId = null;
    intro.classList.add("hidden");
    workspace.classList.remove("hidden");
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startReview() {
    const text = sourceInput.value.trim();
    if (!text) {
      sourceInput.focus();
      announce("Cole o texto que você quer revisar primeiro.");
      return;
    }
    const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    const mode = $("#splitMode").value;
    let parts = paragraphs;
    if (mode === "sentences") {
      const segmenter = typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter("pt-BR", { granularity: "sentence" })
        : null;
      parts = paragraphs.flatMap((paragraph) => {
        if (segmenter) return [...segmenter.segment(paragraph)].map((item) => item.segment.trim()).filter(Boolean);
        return (paragraph.match(/[^.!?]+(?:[.!?]+["'”’)]*)?|[.!?]+/g) || []).map((part) => part.trim()).filter(Boolean);
      });
    }
    segments = parts.map((part) => makeSegment(part, "", part));
    if (!currentDocumentId) {
      const suggestedTitle = segments[0]?.original.split(/\s+/).slice(0, 7).join(" ").slice(0, 52) || "Texto sem título";
      const document = { id: makeId(), title: suggestedTitle, segments, updatedAt: new Date().toISOString() };
      documents.push(document);
      currentDocumentId = document.id;
      saveLibrary();
    }
    persist();
    showWorkspace();
  }

  function finalText() {
    return segments.map((segment) => (segment.revised.trim() || segment.original.trim())).filter(Boolean).join("\n\n");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
    })[character]);
  }

  // Compare words and punctuation separately. Keep memory bounded for long pastes.
  function compareSegment(segment) {
    const original = segment.original || "";
    const revised = segment.revised.trim() || original;
    if (original === revised) {
      const plain = original ? [{value:original,kind:""}] : [];
      return [plain,plain];
    }
    const tokens = s => s.match(/[\p{L}\p{N}\p{M}]+|\s+|[^\s]/gu) || [];
    const a = tokens(original), b = tokens(revised);
    const left = [], right = [];
    const add = (out, value, kind = "") => {
      if (kind && /^\p{P}$/u.test(value)) kind += "P";
      out.push({value, kind});
    };
    let i = 0, j = 0, m = a.length, n = b.length;
    function same() { add(left, a[i++]); add(right, b[j++]); }
    while (i < m && j < n && a[i] === b[j]) same();
    while (m > i && n > j && a[m-1] === b[n-1]) { m--; n--; }
    const width = n-j+1, start = i, offset = j;
    const pos = (x,y) => (x-start)*width+y-offset;
    const dp = (m-i+1)*width <= 2000000 ? new Uint32Array((m-i+1)*width) : null;
    if (dp) {
      for (let x=m-1; x>=i; x--) for (let y=n-1; y>=j; y--) {
        dp[pos(x,y)] = a[x] === b[y] ? 1+dp[pos(x+1,y+1)] :
          Math.max(dp[pos(x+1,y)], dp[pos(x,y+1)]);
      }
    }
    while (i<m && j<n) {
      if (a[i] === b[j]) { same(); continue; }
      let remove;
      if (dp) remove = dp[pos(i+1,j)] >= dp[pos(i,j+1)];
      else {
        const x = a.slice(i+1,Math.min(m,i+65)).indexOf(b[j]);
        const y = b.slice(j+1,Math.min(n,j+65)).indexOf(a[i]);
        remove = y < 0 || (x >= 0 && x <= y);
        if (x < 0 && y < 0) add(right,b[j++],"ins");
      }
      if (remove) add(left,a[i++],"del");
      else add(right,b[j++],"ins");
    }
    while (i<m) add(left,a[i++],"del");
    while (j<n) add(right,b[j++],"ins");
    while (i<a.length) same();
    return [left,right];
  }

  function ink(kind) {
    if (kind.endsWith("P")) return ["174995","DBEBFF"];
    return kind === "del" ? ["982738","FFE0E3"] : ["116347","CCF4DF"];
  }

  function markedHtml(parts) {
    return parts.map(({value,kind}) => {
      if (!kind) return escapeHtml(value);
      const [fg,bg] = ink(kind), tag = kind.startsWith("del") ? "del" : "ins";
      return '<'+tag+' style="color:#'+fg+';background:#'+bg+';font-weight:bold">'+escapeHtml(value)+'</'+tag+'>';
    }).join("") || "—";
  }

  function markedWord(parts) {
    return '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>'+parts.map(({value,kind}) => {
      const [fg,bg] = ink(kind);
      const style = kind ? '<w:rPr><w:b/>'+(kind.startsWith("del") ? '<w:strike/>' : '')+
        '<w:color w:val="'+fg+'"/>'+(kind.startsWith("ins") ? '<w:u w:val="single"/>' : '')+
        '<w:shd w:val="clear" w:fill="'+bg+'"/></w:rPr>' : "";
      return '<w:r>'+style+'<w:t xml:space="preserve">'+xmlEscape(value).replace(/\r?\n/g,'</w:t><w:br/><w:t xml:space="preserve">')+'</w:t></w:r>';
    }).join("")+'</w:p>';
  }

  function imageReport() {
    $("#downloadMenu").open = false;
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "background:#f1f4ef;border:none;border-radius:16px;padding:14px;max-width:96vw;max-height:96dvh;margin:auto;color:#193d32;text-align:center";
    dialog.innerHTML = '<style>dialog::backdrop{background:#112920ad}dialog button{font:600 14px Arial;padding:10px;border:0;border-radius:8px;background:#234b3d;color:white;cursor:pointer}dialog button:disabled{opacity:.4}dialog button[hidden]{display:none}</style>'+
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><strong>Imagem para WhatsApp</strong><button>Fechar</button></div>'+
      '<p style="font:14px Arial;margin:8px">Só trechos alterados, sem comentários.</p>'+
      '<canvas width="1080" height="1440" style="display:block;margin:auto;width:min(82vw,48vh,420px);height:auto"></canvas>'+
      '<div style="display:flex;gap:8px;justify-content:center;align-items:center;margin:10px 0"><button aria-label="Anterior">←</button><span></span><button aria-label="Próxima">→</button></div>'+
      '<button>Baixar PNG</button> <button hidden>Compartilhar</button><div role="status"></div>';
    const [close,prev,next,save,share] = dialog.querySelectorAll("button");
    const canvas = dialog.querySelector("canvas"), c = canvas.getContext("2d");
    const pages = [];
    const font = kind => (kind ? "bold " : "")+"44px Arial, sans-serif";
    const splitter = typeof Intl.Segmenter === "function" && new Intl.Segmenter("pt",{granularity:"grapheme"});
    function wrap(parts) {
      const rows = [[]];
      let x = 0;
      function newline() { rows.push([]); x = 0; }
      function put(value,kind) {
        const w = c.measureText(value).width;
        if (x+w > 936 && x) newline();
        rows[rows.length-1].push({value,kind,x,w});
        x += w;
      }
      for (const {value,kind} of parts) {
        c.font = font(kind);
        for (const piece of value.split(/(\r?\n)/)) {
          if (!piece) continue;
          if (piece.endsWith("\n")) newline();
          else if (c.measureText(piece).width <= 936) put(piece,kind);
          else if (splitter) for (const g of splitter.segment(piece)) put(g.segment,kind);
          else for (const ch of piece) put(ch,kind);
        }
      }
      return rows;
    }
    segments.forEach((s,index) => {
      if (!s.revised.trim() || s.revised.trim() === s.original) return;
      const [before,after] = compareSegment(s).map(wrap);
      for (let k=0; k<Math.max(before.length,after.length); k+=8) {
        pages.push({index, before:before.slice(k,k+8), after:after.slice(k,k+8), part:k/8+1});
      }
    });
    if (!pages.length) return announce("Ainda não há alterações para mostrar.");
    let current = 0, file;
    function render() {
      const p = pages[current], id = current;
      const count = (current+1)+" de "+pages.length;
      dialog.querySelector("span").textContent = count;
      prev.disabled = !current;
      next.disabled = current === pages.length-1;
      save.disabled = share.disabled = true;
      const status = dialog.querySelector('[role="status"]');
      status.textContent = "";
      c.fillStyle = "#fff"; c.fillRect(0,0,1080,1440);
      function label(value,y,color,size,x=72) {
        c.fillStyle = color; c.font = "bold "+size+"px Arial"; c.fillText(value,x,y);
      }
      c.fillStyle = "#193e33"; c.fillRect(0,0,1080,134);
      label("Revisor",86,"white",54);
      label("TRECHO "+(p.index+1)+(p.part>1 ? "  ·  PARTE "+p.part : ""),80,"#cef1df",30,588);
      function block(rows,y,title,color) {
        label(title,y,color,30);
        if (!rows.length) label("Fim do trecho",y+72,"#65726b",32);
        rows.forEach((row,i) => {
          const base = y+74+i*59;
          for (const {value,kind,x,w} of row) {
            const [fg,bg] = ink(kind);
            if (kind) { c.fillStyle = "#"+bg; c.fillRect(72+x,base-43,w,55); }
            c.font = font(kind); c.fillStyle = kind ? "#"+fg : "#202e29";
            c.fillText(value,72+x,base);
            if (kind) c.fillRect(72+x,base+(kind.startsWith("del") ? -14 : 6),w,3);
          }
        });
      }
      block(p.before,211,"ORIGINAL","#982738");
      block(p.after,789,"REVISADO","#116347");
      c.fillStyle = "#dae4de"; for (const y of [728,1320]) c.fillRect(72,y,936,2);
      label("Remoção",1390,"#982738",30);
      label("Inclusão",1390,"#116347",30,265);
      label("Pontuação",1390,"#174995",30,450);
      label(count,1390,"#43584f",28,800);
      canvas.toBlob(blob => {
        if (id !== current || !dialog.open) return;
        if (!blob) { status.textContent = "Não foi possível gerar a imagem."; return; }
        file = new File([blob],"revisao-"+(id+1)+"-de-"+pages.length+".png",{type:"image/png"});
        save.disabled = false;
        share.hidden = !(navigator.share && navigator.canShare?.({files:[file]}));
        share.disabled = false;
      },"image/png");
    }
    save.onclick = () => {
      const link = document.createElement("a");
      link.download = file.name; link.href = URL.createObjectURL(file);
      link.click(); setTimeout(() => URL.revokeObjectURL(link.href),30000);
    };
    share.onclick = async () => {
      try { await navigator.share({files:[file]}); }
      catch (e) { if (e.name !== "AbortError") status.textContent = "Baixe o PNG e anexe no WhatsApp."; }
    };
    prev.onclick = () => { current--; render(); };
    next.onclick = () => { current++; render(); };
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal(); render();
  }

  const imageButton = document.createElement("button");
  imageButton.type = "button";
  imageButton.textContent = "WhatsApp (.png)";
  imageButton.onclick = imageReport;
  $("#exportWordButton").after(imageButton);

  function reportHtml() {
    const rows = segments.map((segment, index) => {
      const [left,right] = compareSegment(segment);
      return `
      <tr>
        <td class="number">${String(index + 1).padStart(2, "0")}</td>
        <td>${markedHtml(left)}</td>
        <td>${escapeHtml(segment.comments || "—")}</td>
        <td>${markedHtml(right)}</td>
      </tr>`; }).join("");
    const today = new Date().toLocaleDateString("pt-BR");
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Relatório de revisão — Revisor</title>
<style>
del,ins,b{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{size:landscape;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#20231f;margin:32px auto;max-width:1200px;padding:0 18px}header{border-bottom:3px solid #344f43;padding-bottom:18px;margin-bottom:24px}header p{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#68736a;margin:0 0 9px}h1{font-size:28px;margin:0 0 7px}header small{color:#73776e}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px}th{background:#344f43;color:#fff;text-align:left;padding:10px;border:1px solid #344f43}td{vertical-align:top;padding:11px;border:1px solid #d8d9d1;white-space:pre-wrap;line-height:1.55;overflow-wrap:anywhere}tbody tr:nth-child(even){background:#f6f6f1}.number{width:38px;color:#81877e;font-family:monospace}th:first-child{width:44px}footer{margin-top:22px;color:#83877f;font-size:10px}@media screen{body{background:#f5f4ef}table{background:#fff}}
</style></head><body><header><p>Revisor · relatório de revisão</p><h1>Correções da copy</h1><small>${today} · ${segments.length} ${segments.length === 1 ? "segmento" : "segmentos"}</small><div style="font-size:13px;margin-top:12px"><del style="background:#ffe0e3">Remoção</del> · <ins style="background:#ccf4df">Inclusão</ins> · <b style="background:#dbebff">Pontuação</b></div></header>
<table><thead><tr><th>#</th><th>Original</th><th>Comentários</th><th>Texto revisado</th></tr></thead><tbody>${rows}</tbody></table>
<footer>Relatório gerado pelo Revisor.</footer></body></html>`;
  }

  function xmlEscape(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;",
    })[character]);
  }

  function docxParagraph(value, options = {}) {
    const lines = String(value).split(/\r?\n/);
    const runStyle = `${options.bold ? "<w:b/>" : ""}${options.color ? `<w:color w:val="${options.color}"/>` : ""}${options.size ? `<w:sz w:val="${options.size}"/>` : ""}`;
    const runs = lines.map((line, index) => `${index ? "<w:r><w:br/></w:r>" : ""}<w:r>${runStyle ? `<w:rPr>${runStyle}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEscape(line || " ")}</w:t></w:r>`).join("");
    const after = options.after ?? 100;
    return `<w:p><w:pPr><w:spacing w:after="${after}"/></w:pPr>${runs}</w:p>`;
  }

  function docxCell(value, width, header = false) {
    const fill = header ? '<w:shd w:fill="344F43"/><w:tcMar><w:top w:w="110" w:type="dxa"/><w:start w:w="100" w:type="dxa"/><w:bottom w:w="110" w:type="dxa"/><w:end w:w="100" w:type="dxa"/></w:tcMar>' : '<w:tcMar><w:top w:w="100" w:type="dxa"/><w:start w:w="100" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:end w:w="100" w:type="dxa"/></w:tcMar>';
    const text = Array.isArray(value) ? markedWord(value) : docxParagraph(value, { bold: header, color: header ? "FFFFFF" : "27352C", after: 0 });
    return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${fill}<w:vAlign w:val="top"/></w:tcPr>${text}</w:tc>`;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipFiles(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;
    let centralSize = 0;
    files.forEach(([name, content]) => {
      const nameBytes = encoder.encode(name);
      const data = encoder.encode(content);
      const crc = crc32(data);
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, 0, true); lv.setUint16(12, 0x21, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true); local.set(nameBytes, 30);
      localParts.push(local, data);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, localOffset, true);
      central.set(nameBytes, 46);
      centralParts.push(central);
      localOffset += local.length + data.length;
      centralSize += central.length;
    });
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, localOffset, true); ev.setUint16(20, 0, true);
    return new Blob([...localParts, ...centralParts, end], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  function reportDocx() {
    const widths = [700, 4900, 4400, 5400];
    const border = '<w:tblBorders><w:top w:val="single" w:sz="5" w:color="D8D9D1"/><w:left w:val="single" w:sz="5" w:color="D8D9D1"/><w:bottom w:val="single" w:sz="5" w:color="D8D9D1"/><w:right w:val="single" w:sz="5" w:color="D8D9D1"/><w:insideH w:val="single" w:sz="5" w:color="D8D9D1"/><w:insideV w:val="single" w:sz="5" w:color="D8D9D1"/></w:tblBorders>';
    const headers = ["#", "Original", "Comentários", "Texto revisado"];
    const headerRow = `<w:tr>${headers.map((value, index) => docxCell(value, widths[index], true)).join("")}</w:tr>`;
    const rows = segments.map((segment, index) => {
      const [left,right] = compareSegment(segment);
      const values = [String(index + 1).padStart(2, "0"), left.length ? left : "—", segment.comments || "—", right.length ? right : "—"];
      return `<w:tr>${values.map((value, cellIndex) => docxCell(value, widths[cellIndex])).join("")}</w:tr>`;
    }).join("");
    const date = new Date().toLocaleDateString("pt-BR");
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${docxParagraph("Correções da copy", { bold: true, color: "263D33", size: 36, after: 80 })}${docxParagraph("Vermelho indica remoção, verde indica inclusão e azul indica mudança de pontuação.", {after:80})}${docxParagraph(`Relatório de revisão · ${date} · ${segments.length} ${segments.length === 1 ? "segmento" : "segmentos"}`, { after: 260 })}<w:tbl><w:tblPr><w:tblW w:w="15400" w:type="dxa"/><w:tblLayout w:type="fixed"/>${border}</w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${headerRow}${rows}</w:tbl><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
    const relationships = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
    return zipFiles([["[Content_Types].xml", contentTypes], ["_rels/.rels", relationships], ["word/document.xml", documentXml]]);
  }

  function downloadReport(format) {
    if (!segments.length) return announce("Adicione pelo menos um segmento antes de baixar.");
    const isWord = format === "docx";
    const blob = isWord ? reportDocx() : new Blob([reportHtml()], { type: "text/html;charset=utf-8" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    const date = new Date();
    const dateLabel = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
    link.href = url;
    link.download = `relatorio-revisao-${dateLabel}.${isWord ? "docx" : "html"}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("#downloadMenu").open = false;
    announce(isWord ? "Relatório Word (.docx) baixado." : "Relatório HTML baixado.");
  }

  // Um clique ou foco em qualquer uma das três colunas destaca a linha inteira.
  segmentsEl.addEventListener("pointerdown", (event) => {
    const row = event.target.closest(".segment-row");
    if (row) setActiveSegment(row.dataset.id);
  });
  segmentsEl.addEventListener("focusin", (event) => {
    const row = event.target.closest(".segment-row");
    if (row) setActiveSegment(row.dataset.id);
  });
  document.addEventListener("pointerdown", (event) => {
    if (!segmentsEl.contains(event.target) && !event.target.closest("#grammarCheckButton")) setActiveSegment(null);
  });
  document.addEventListener("focusin", (event) => {
    if (!segmentsEl.contains(event.target) && !event.target.closest("#grammarCheckButton")) setActiveSegment(null);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && activeSegmentId && !$("#documentsDialog").open) {
      setActiveSegment(null);
    }
  });

  $("#startButton").addEventListener("click", startReview);
  $("#homeLink").addEventListener("click", (event) => {
    event.preventDefault();
    startNewDocument();
  });
  $("#backButton").addEventListener("click", () => {
    workspace.classList.add("hidden");
    intro.classList.remove("hidden");
    sourceInput.value = segments.map((segment) => segment.original).join("\n\n");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#documentsButton").addEventListener("click", () => {
    renderDocumentList();
    $("#documentsDialog").showModal();
  });
  $("#closeDocumentsButton").addEventListener("click", () => $("#documentsDialog").close());
  $("#newDocumentButton").addEventListener("click", startNewDocument);
  $("#dialogNewDocumentButton").addEventListener("click", startNewDocument);
  $("#addButton").addEventListener("click", () => {
    const segment = makeSegment();
    segments.push(segment);
    render();
    persist();
    segmentsEl.lastElementChild?.querySelector(".original textarea")?.focus();
  });
  $("#copyButton").addEventListener("click", async () => {
    const text = finalText();
    if (!text) return announce("Adicione texto revisado antes de copiar.");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporary = document.createElement("textarea");
        temporary.value = text;
        temporary.style.position = "fixed";
        temporary.style.opacity = "0";
        document.body.append(temporary);
        temporary.select();
        const copied = document.execCommand("copy");
        temporary.remove();
        if (!copied) throw new Error("copy failed");
      }
      announce("Versão final copiada.");
    } catch {
      announce("Não foi possível acessar a área de transferência.");
    }
  });
  $("#exportButton").addEventListener("click", () => {
    const text = finalText();
    if (!text) return announce("Adicione texto revisado antes de baixar.");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "copy-revisada.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  });
  $("#exportHtmlButton").addEventListener("click", () => downloadReport("html"));
  $("#exportWordButton").addEventListener("click", () => downloadReport("docx"));

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (Array.isArray(saved?.documents)) {
      documents = saved.documents;
      const active = documents.find((document) => document.id === saved.activeDocumentId);
      if (active) openDocument(active.id);
      else renderDocumentList();
    } else if (saved?.segments?.length) {
      const document = { id: makeId(), title: "Texto salvo", segments: saved.segments, updatedAt: new Date().toISOString() };
      documents = [document];
      currentDocumentId = document.id;
      segments = document.segments;
      saveLibrary();
      sourceInput.value = segments.map((segment) => segment.original).join("\n\n");
      showWorkspace();
    } else {
      renderDocumentList();
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    renderDocumentList();
  }
})();
