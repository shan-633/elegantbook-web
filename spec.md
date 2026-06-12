You are a senior software engineer and product expert.

There is a LaTeX template on GitHub called `ElegantBook`. Please search for it, review its structure and usage, and also research relevant LaTeX compilation and rendering methods.

Your task is to build a web app for previewing and inspecting LaTeX ElegantBook content in the browser.

App layout requirements:

1. The page should be divided into three main areas:
   - A left navigation sidebar that takes 15% of the page width.
   - The remaining 85% should be split into two equal columns.
   - The left column should be a chat-style interaction panel, similar to an AI dialogue interface.
   - The right column should be the LaTeX preview/code area.

2. In the right preview/code area:
   - Add a file selector so the user can choose a `.tex` LaTeX file.
   - Add tabs at the top of this area.
   - The first tab should show the rendered visual result of the LaTeX content as embeddable HTML elements.
   - The second tab should show the original LaTeX source code.

Core functional requirements:

1. The app should mainly be used to display LaTeX ElegantBook source code and its corresponding rendered visual content in the frontend.

2. Research and think about better ways to optimize LaTeX-to-HTML rendering performance in the browser or web app.
   Consider approaches such as:
   - incremental rendering
   - section-level parsing and rendering
   - caching rendered blocks
   - avoiding full-page re-rendering
   - using a fast LaTeX-to-HTML renderer when possible
   - rendering only changed sections after file updates
   - using web workers to avoid blocking the main UI thread

3. Implement the rendering optimization method you think is most practical for this project.

4. The rendered content should appear in the first tab of the right panel.

5. The original LaTeX source code should appear in the second tab of the right panel.

Implementation expectations:

- Build a practical runnable web app.
- Choose a suitable frontend stack based on the current project environment.
- Keep the UI clean and usable.
- The sidebar should look like a real navigation area, not a placeholder.
- The chat-style panel should look like an actual AI dialogue area.
- The preview area should support switching between rendered output and source code.
- Include clear setup and run instructions.
- If full LaTeX compilation is too heavy for the browser, implement a reasonable MVP that converts common LaTeX structures into HTML and clearly document the limitations.
- Prefer a design that can be extended later to support server-side LaTeX compilation or more complete ElegantBook rendering.