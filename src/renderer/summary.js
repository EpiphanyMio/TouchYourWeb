const pageSummary = (() => {
  const panel = document.getElementById('page-summary');
  const note = document.getElementById('summary-note');
  const list = document.getElementById('summary-list');
  const refresh = document.getElementById('refresh-summary');
  const labels = { link: '链接', button: '按钮', textbox: '输入', heading: '标题' };
  let key;
  let generation = 0;

  function show(snapshot) {
    const items = snapshot.candidates.filter((c) => !c.disabled);
    const links = items.filter((c) => c.role === 'link' || c.role === 'button');
    const others = items.filter((c) => c.role !== 'link' && c.role !== 'button');
    const visible = [...links, ...others].slice(0, 4);
    note.textContent = visible.length ? '选择下列文字，在原网页上标出位置。' : '未找到可标出的标题或入口。';
    for (const item of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      const kind = document.createElement('span');
      kind.textContent = labels[item.role];
      const name = document.createElement('strong');
      name.textContent = item.name;
      button.append(kind, name);
      button.addEventListener('click', async () => {
        entryFinder.unselect();
        const before = generation;
        const result = await window.desktop.highlight({ id: item.id, pageVersion: snapshot.pageVersion });
        if (before !== generation) return;
        note.textContent = result.ok ? '已标出“' + item.name + '”，请在原网页核对。' : result.error;
        for (const el of list.children) el.classList.toggle('selected', result.ok && el === button);
        if (result.stale) {
          list.replaceChildren();
          refresh.focus();
        }
      });
      list.append(button);
    }
  }
  async function read() {
    entryFinder.reset();
    const request = ++generation;
    list.replaceChildren();
    note.textContent = '正在读取页面…';
    const result = await window.desktop.readPage();
    if (generation !== request) return;
    if (result.ok) show(result.snapshot);
    else note.textContent = result.error;
  }

  refresh.addEventListener('click', read);
  return {
    showSearchPage(snapshot) {
      generation++;
      list.replaceChildren();
      show(snapshot);
    },
    update(state) {
      const next = state.status === 'ready' ? state.pageKey : undefined;
      if (key === next) return;
      key = next;
      panel.hidden = key === undefined;
      if (panel.hidden) {
        entryFinder.reset();
        generation++;
        list.replaceChildren();
      } else {
        read();
      }
    },
  };
})();
