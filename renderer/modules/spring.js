// renderer/modules/spring.js
// Spring animation helper for smooth, natural motion
// Based on spring physics with configurable tension, friction, and precision

export class Spring {
  constructor(config = {}) {
    this.tension = config.tension || 170;
    this.friction = config.friction || 26;
    this.precision = config.precision || 0.01;
    this.velocity = 0;
    this.value = config.initialValue || 0;
    this.target = config.initialValue || 0;
    this.onUpdate = config.onUpdate || (() => {});
    this.onComplete = config.onComplete || (() => {});
    this.animating = false;
    this.frameId = null;
  }

  setTarget(target, immediate = false) {
    this.target = target;
    if (immediate) {
      this.value = target;
      this.velocity = 0;
      this.onUpdate(this.value);
      return;
    }
    if (!this.animating) {
      this.start();
    }
  }

  setValue(value) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.onUpdate(this.value);
  }

  start() {
    if (this.animating) return;
    this.animating = true;
    this.tick();
  }

  stop() {
    this.animating = false;
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      this.frameId = null;
    }
  }

  tick() {
    if (!this.animating) return;

    const dt = 1 / 60; // Fixed timestep for consistency
    const displacement = this.target - this.value;
    const springForce = displacement * this.tension;
    const dampingForce = this.velocity * this.friction;
    const acceleration = springForce - dampingForce;

    this.velocity += acceleration * dt;
    this.value += this.velocity * dt;

    this.onUpdate(this.value);

    const isAtRest = Math.abs(this.velocity) < this.precision && Math.abs(displacement) < this.precision;
    if (isAtRest) {
      this.value = this.target;
      this.velocity = 0;
      this.onUpdate(this.value);
      this.animating = false;
      this.onComplete(this.value);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  // Spring to value with optional callback
  static animate(config) {
    const spring = new Spring(config);
    spring.setTarget(config.target);
    return spring;
  }
}

// Spring presets for common UI animations
export const SpringPresets = {
  // Gentle, bouncy - for widget spawn, panel open
  gentle: { tension: 170, friction: 26 },
  // Quick, snappy - for button press, toggle
  snappy: { tension: 280, friction: 22 },
  // Slow, smooth - for camera fly-to, zoom
  smooth: { tension: 120, friction: 20 },
  // Very bouncy - for celebratory moments
  bouncy: { tension: 200, friction: 16 },
  // Stiff, precise - for magnetic snap
  stiff: { tension: 400, friction: 30 },
  // Soft, subtle - for hover lift
  soft: { tension: 100, friction: 30 },
};

// Vector spring for 2D/3D animations
export class VectorSpring {
  constructor(config = {}) {
    this.tension = config.tension || 170;
    this.friction = config.friction || 26;
    this.precision = config.precision || 0.01;
    this.velocity = { x: 0, y: 0 };
    this.value = { x: config.initialValue?.x || 0, y: config.initialValue?.y || 0 };
    this.target = { x: config.initialValue?.x || 0, y: config.initialValue?.y || 0 };
    this.onUpdate = config.onUpdate || (() => {});
    this.onComplete = config.onComplete || (() => {});
    this.animating = false;
    this.frameId = null;
  }

  setTarget(target, immediate = false) {
    this.target = { ...target };
    if (immediate) {
      this.value = { ...target };
      this.velocity = { x: 0, y: 0 };
      this.onUpdate(this.value);
      return;
    }
    if (!this.animating) {
      this.start();
    }
  }

  start() {
    if (this.animating) return;
    this.animating = true;
    this.tick();
  }

  stop() {
    this.animating = false;
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      this.frameId = null;
    }
  }

  tick() {
    if (!this.animating) return;

    const dt = 1 / 60;
    const dx = this.target.x - this.value.x;
    const dy = this.target.y - this.value.y;
    const springForceX = dx * this.tension;
    const springForceY = dy * this.tension;
    const dampingForceX = this.velocity.x * this.friction;
    const dampingForceY = this.velocity.y * this.friction;
    const ax = springForceX - dampingForceX;
    const ay = springForceY - dampingForceY;

    this.velocity.x += ax * dt;
    this.velocity.y += ay * dt;
    this.value.x += this.velocity.x * dt;
    this.value.y += this.velocity.y * dt;

    this.onUpdate(this.value);

    const isAtRest = 
      Math.abs(this.velocity.x) < this.precision && Math.abs(dx) < this.precision &&
      Math.abs(this.velocity.y) < this.precision && Math.abs(dy) < this.precision;
    
    if (isAtRest) {
      this.value = { ...this.target };
      this.velocity = { x: 0, y: 0 };
      this.onUpdate(this.value);
      this.animating = false;
      this.onComplete(this.value);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }
}

// Stagger helper for animating multiple elements
export function stagger(items, delay = 50) {
  return items.map((item, i) => ({
    ...item,
    delay: i * delay,
  }));
}

// Easing functions for non-spring animations
export const Easing = {
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeOutQuart: (t) => 1 - Math.pow(1 - t, 4),
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5),
  easeOutExpo: (t) => t === 1 ? 1 : 1 - Math.pow(2, -10 * t),
  easeOutCirc: (t) => Math.sqrt(1 - Math.pow(t - 1, 2)),
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  easeInOutCubic: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
};

// Animation queue for sequential animations
export class AnimationQueue {
  constructor() {
    this.queue = [];
    this.running = false;
  }

  add(animationFn) {
    this.queue.push(animationFn);
    if (!this.running) this.next();
  }

  async next() {
    if (this.queue.length === 0) {
      this.running = false;
      return;
    }
    this.running = true;
    const animation = this.queue.shift();
    try {
      await animation();
    } catch (e) {
      console.error('Animation error:', e);
    }
    this.next();
  }

  clear() {
    this.queue = [];
    this.running = false;
  }
}

// Global reduced motion check
export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Create a spring that respects reduced motion
export function createResponsiveSpring(config) {
  if (prefersReducedMotion()) {
    return {
      setTarget: (target, immediate = true) => {
        config.onUpdate?.(target);
        config.onComplete?.(target);
      },
      setValue: (value) => config.onUpdate?.(value),
      start: () => {},
      stop: () => {},
    };
  }
  return new Spring(config);
}