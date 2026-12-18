(() => {
  const one = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const root = document.documentElement;
  one('.tools').hidden = false;
  const modes = all('button[data-mode]');
  for (const button of modes) {
    button.onclick = () => {
      root.dataset.mode = button.dataset.mode;
      modes.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    };
  }
  let size = 100;
  const steps = all('[data-step]');
  for (const button of steps) {
    button.onclick = () => {
      size = Math.max(90, Math.min(130, size + Number(button.dataset.step) * 10));
      root.dataset.size = String(size);
      for (const b of steps) b.disabled = size === (Number(b.dataset.step) < 0 ? 90 : 130);
    };
  }

  const collect = one('#collect');
  const panel = one('#notes');
  const output = one('#notes textarea');
  const feedback = one('#feedback');
  const cards = all('.card');
  function refresh() {
    const sections = [];
    for (const card of cards) {
      const note = card.querySelector('textarea').value.trim();
      card.querySelector('.comment').classList.toggle('filled', Boolean(note));
      if (!note) continue;
      const title = card.querySelector('h2').textContent;
      const refs = [...card.querySelectorAll('.panel h3 span')].map(el => el.textContent);
      const paths = [...new Set(refs)];
      sections.push(['[' + card.querySelector('.card-id').textContent + '] ' + title, ...paths, note].join('\n'));
    }
    output.value = [one('h1').textContent, ...sections].join('\n\n');
    feedback.textContent = '';
    collect.disabled = !sections.length;
    if (collect.disabled) {
      panel.hidden = true;
      collect.setAttribute('aria-expanded', 'false');
    }
  }
  for (const card of cards) {
    const toggle = card.querySelector('.comment');
    const label = card.querySelector('.note');
    toggle.hidden = false;
    toggle.onclick = () => {
      label.hidden = !label.hidden;
      toggle.setAttribute('aria-expanded', String(!label.hidden));
      if (!label.hidden) label.querySelector('textarea').focus();
    };
    label.querySelector('textarea').oninput = refresh;
  }
  collect.onclick = () => {
    panel.hidden = !panel.hidden;
    collect.setAttribute('aria-expanded', String(!panel.hidden));
    refresh();
  };
  one('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      feedback.textContent = 'コピーしました';
    } catch {
      output.select();
      feedback.textContent = '選択した内容を手動でコピーしてください';
    }
  };
  refresh();
})();
