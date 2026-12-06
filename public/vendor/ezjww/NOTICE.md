# Third-party parser notice

The files in this directory include the browser WebAssembly build of **ezjww 0.7.13**, licensed under MIT. The package reads JWW/JWC/JWS documents and converts CAD geometry using a Rust core.

- Upstream repository: https://github.com/monozukuri-ai/ezjww
- Source revision used for this build: `e048f97264146e3b7eed63fe3f702e45e77852a7`
- Package metadata: https://github.com/monozukuri-ai/ezjww/blob/main/packages/ezjww/package.json
- License: `LICENSE` in this directory; copyright notice is preserved.
- Browser build: `wasm-pack 0.15.0`, `--target web`, release profile.

The compiled parser is loaded locally in a Web Worker. The site does not upload the selected drawing. A successful parse confirms that this parser accepted the file; it does not prove that every source feature was displayed or that room boundaries and measurements are correct.
