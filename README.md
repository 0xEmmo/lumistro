# Emmanuel Balogun Portfolio

Portfolio for Emmanuel Balogun, full-stack and mobile app developer in Lagos. Live at <https://lumistro.vercel.app>.

## Design

The site is built around a long-exposure photograph of Lagos traffic at night. The name in the hero is drawn by thousands of points of light (WebGL2, `src/lib/lightfield.ts`) that react to the pointer and, on scroll, release into headlight and taillight trails along a curving road. Project screenshots develop from negative to print as they enter the viewport, and the project index sits on a danfo-yellow slab.

- Type: Anybody (variable width) for display, Literata for text, both via `next/font`.
- Motion: GSAP ScrollTrigger and Lenis; route changes use React's `ViewTransition`.
- Reduced motion: the light field, smooth scrolling and reveals switch off, and the page reads as static.

## Content

- `src/content/site.ts`: positioning, OpinionMarket experience, capabilities, about.
- `src/content/projects.ts`: every case study, its screenshot and its filter category.
- `public/work/`: project screenshots (WebP).

## Run

```bash
npm install
npm run dev
```
