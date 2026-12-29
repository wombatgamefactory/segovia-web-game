// A bare table for testing the screens around the real one. The browser test
// serves this file in place of src/ui/table/index.js, so its imports are
// relative to that place.

export function mountTable(root, controller, { onFinish, onExit, onHelp }) {
  let finished = false;
  const button = (id, label, onclick) => {
    const node = document.createElement('button');
    node.id = id;
    node.textContent = label;
    node.className = 'btn quiet';
    node.onclick = onclick;
    return node;
  };
  const status = document.createElement('p');
  status.id = 'st-status';
  status.style.color = '#fff';

  // One bot move, or one whole turn played for the human.
  function move() {
    if (controller.waitingFor === 'bot') controller.playBot();
    else {
      for (let i = 0; i < 40; i += 1) {
        if (controller.step.name === 'confirm') { controller.confirm(); break; }
        const legal = controller.step.choices.filter((one) => one.legal);
        const wanted = legal.find((one) => one.id === 'scoreSettlement') ?? legal.find((one) => one.id === 'playCard') ?? legal[0];
        if (controller.phase === 'draft') { controller.choose(wanted.id); break; }
        controller.choose(wanted.id);
      }
    }
  }
  function draw() {
    status.textContent = `${controller.phase}, turn ${controller.state.turnCount}`;
    if (controller.phase === 'over' && !finished) {
      finished = true;
      onFinish();
    }
  }
  const stop = controller.subscribe(draw);
  root.replaceChildren(
    status,
    button('st-move', 'One move', () => { move(); draw(); }),
    button('st-finish', 'Play to the end', () => {
      while (controller.phase !== 'over') move();
      draw();
    }),
    button('st-help', 'Help', onHelp),
    button('st-exit', 'Exit', onExit),
  );
  draw();
  return { destroy: () => { stop(); root.replaceChildren(); } };
}
