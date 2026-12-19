# VetAnat — VCI Veterinary Anatomy (Osteology)

Mobile-first study utility for Indian B.V.Sc. & A.H. students (VCI syllabus, Ox-first).

## Folder Structure
- `index.html` — SEO-ready semantic HTML5 shell with JSON-LD schema
- `styles.css` — Swiss/editorial utility stylesheet
- `app.js` — Zero-dependency study engine (MCQs, Timed Mock Test, Species Compare, Viva Flashcards, Blank-and-Fill Spotting, Mistakes Vault)
- `data/osteology_mcqs.json` — Drop up to 200+ MCQs here without editing UI code
- `data/osteology_compare.json` — Ox-first species comparison rows (`ox`, `horse`, `dog`, `pig`, `fowl`)
- `data/osteology_viva.json` — Rapid-fire 1-line practical viva flashcards
- `data/osteology_spotting.json` — AI specimen plates (with pin coordinates) & 5-Second ID checklists
- `images/` — Optimized osteology plates (`scapula_ox.jpg`, `humerus_ox.jpg`, `pelvis_ox.jpg`, `skull_ox.jpg`)
- `robots.txt` & `sitemap.xml` — Ready for Google Search Console

## Deploy to GitHub + Cloudflare Pages + Google Search Console
1. Upload all files in this folder to a new GitHub repository.
2. In Cloudflare Pages, click **Create a project → Connect to Git**, select the repo, leave **Build command** blank, and set **Build output directory** to `/`.
3. Once deployed, replace `https://your-domain.pages.dev/` in `robots.txt` and `sitemap.xml` with your live Cloudflare URL (or custom domain).
4. Open **Google Search Console**, verify your domain/URL, and submit `sitemap.xml`.
