/* ==========================================================================
   Swipe Live — Lightweight Offline Confetti Cannon for Dramatic Winner Reveal
   ========================================================================== */

function launchConfetti(canvas, durationMs = 4200) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();

  const colors = ['#C85A32', '#D4A017', '#15803D', '#2563EB', '#BE123C', '#0F766E', '#F5F0E6'];
  const pieces = Array.from({ length: 140 }, (_, i) => ({
    x: i % 2 === 0 ? Math.random() * canvas.width * 0.25 : canvas.width * (0.75 + Math.random() * 0.25),
    y: canvas.height * (0.7 + Math.random() * 0.2),
    vx: (i % 2 === 0 ? 1 : -1) * (3 + Math.random() * 7),
    vy: -(11 + Math.random() * 11),
    w: 7 + Math.random() * 7,
    h: 5 + Math.random() * 8,
    color: colors[i % colors.length],
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    gravity: 0.24 + Math.random() * 0.12,
  }));

  const endAt = Date.now() + durationMs;

  function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.992;
      p.rot += p.vrot;
      if (p.y < canvas.height + 40) alive = true;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });

    if (alive && Date.now() < endAt) {
      requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(frame);
}

window.launchConfetti = launchConfetti;
