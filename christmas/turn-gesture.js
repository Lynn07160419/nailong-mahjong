// Direction locks once per contact. Incremental movement keeps reversals responsive
// even when a finger has travelled beyond the tree's viewing-angle limit.
export function createTurnGesture(x, y, width, touch) {
  let intent = 'pending', lastX = x;
  const sensitivity = 1.4 / Math.max(240, width);
  return {
    move(nextX, nextY, angle) {
      const dx = nextX - x, dy = nextY - y;
      if (intent === 'pending' && Math.hypot(dx, dy) >= 8) {
        if (!touch || Math.abs(dx) > Math.abs(dy) * 1.15) intent = 'turn';
        else if (Math.abs(dy) > Math.abs(dx) * 1.15) intent = 'scroll';
      }
      if (intent !== 'turn') return { intent, angle };
      const nextAngle = Math.max(-.6, Math.min(.6, angle + (nextX - lastX) * sensitivity));
      lastX = nextX;
      return { intent, angle: nextAngle };
    },
  };
}
