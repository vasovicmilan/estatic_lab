// Product / service / package media (includes/components/media-viewer.ejs): thumbnails, arrows,
// counter, and a frame shaped like the first photo so there are no empty sides.
(function () {
  document.querySelectorAll("[data-media-viewer]").forEach(function (root) {
    const track = root.querySelector("[data-mv-track]");
    const slides = Array.from(root.querySelectorAll("[data-mv-slide]"));
    const thumbs = Array.from(root.querySelectorAll("[data-mv-thumb]"));
    const strip = root.querySelector("[data-mv-thumbs]");
    const count = root.querySelector("[data-mv-count]");
    const prev = root.querySelector("[data-mv-prev]");
    const next = root.querySelector("[data-mv-next]");
    let index = 0;
    let settleTimer = null;

    // Chrome sizes a video's controls once, even while the slide is still outside the frame, and
    // keeps them that narrow until playback starts. So a video gets them only once it has arrived.
    slides.forEach((slide) => {
      const video = slide.querySelector("video");
      if (video) video.controls = false;
    });
    function settle() {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        slides.forEach((slide, n) => {
          const video = slide.querySelector("video");
          if (video) video.controls = n === index;
        });
      }, 200);
    }

    function fit(width, height) {
      if (!width || !height) return;
      const ratio = Math.min(1.6, Math.max(0.5625, width / height));
      // already (nearly) right from the server: do not resize the stage, that would shift the page
      const current = parseFloat(getComputedStyle(root).getPropertyValue("--ratio"));
      if (Math.abs(current - ratio) <= 0.011) return;
      root.style.setProperty("--ratio", ratio.toFixed(4));
    }
    const first = slides[0] && slides[0].querySelector("img, video");
    if (first && first.tagName === "IMG") {
      if (first.complete) fit(first.naturalWidth, first.naturalHeight);
      else first.addEventListener("load", () => fit(first.naturalWidth, first.naturalHeight));
    } else if (first) {
      if (first.readyState >= 1) fit(first.videoWidth, first.videoHeight);
      else first.addEventListener("loadedmetadata", () => fit(first.videoWidth, first.videoHeight));
    }

    function mark(i) {
      if (i !== index) {
        const video = slides[index].querySelector("video");
        if (video) video.pause();
      }
      index = i;
      thumbs.forEach((thumb, n) => thumb.setAttribute("aria-current", String(n === i)));
      if (count) count.textContent = `${i + 1} / ${slides.length}`;
      if (prev) prev.hidden = i === 0;
      if (next) next.hidden = i === slides.length - 1;
      const thumb = thumbs[i];
      if (thumb && strip) {
        // scroll only the strip, never the page
        strip.scrollTo({
          left: thumb.offsetLeft - (strip.clientWidth - thumb.offsetWidth) / 2,
          top: thumb.offsetTop - (strip.clientHeight - thumb.offsetHeight) / 2,
          behavior: "smooth",
        });
      }
    }

    function go(i) {
      const target = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: target * track.clientWidth, behavior: "smooth" });
    }

    thumbs.forEach((thumb, i) => thumb.addEventListener("click", () => go(i)));
    if (prev) prev.addEventListener("click", () => go(index - 1));
    if (next) next.addEventListener("click", () => go(index + 1));
    track.addEventListener("scroll", () => {
      const i = Math.round(track.scrollLeft / (track.clientWidth || 1));
      if (i !== index) mark(i);
      settle(); // restarts on every scroll step, so it runs after the movement stops
    }, { passive: true });
    mark(0);
    settle();
  });
})();
