import type { MouseEvent } from "react";

const pages = [
  ["privacy", "Privacy"],
  ["terms", "Terms of Use"],
  ["limits", "Supported Files & Limits"],
  ["support", "Support"],
] as const;

const repo = "https://github.com/Sathwik-Prabha/sathwik-studio-essential";
type InfoPage = (typeof pages)[number][0];

export function currentInfoPage() {
  return pages.find(([id]) => location.hash === "#" + id)?.[0];
}

export function infoOrigin(): InfoPage | undefined {
  return history.state?.infoOrigin;
}

function handleLink(event: MouseEvent<HTMLAnchorElement>) {
  if (
    event.button !== 0 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return false;
  event.preventDefault();
  return true;
}

function openInfo(
  event: MouseEvent<HTMLAnchorElement>,
  id: InfoPage,
  active?: InfoPage,
) {
  if (!handleLink(event) || active === id) return;
  const state = history.state ?? {};
  if (!active) {
    history.pushState({ ...state, infoOrigin: id, infoDepth: 1 }, "", "#" + id);
  } else if (state.infoDepth) {
    history.pushState(
      { ...state, infoDepth: state.infoDepth + 1 },
      "",
      "#" + id,
    );
  } else {
    // A direct info link has no earlier compressor entry to return to.
    history.replaceState(state, "", "#" + id);
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

function closeInfo(event: MouseEvent<HTMLAnchorElement>) {
  if (!handleLink(event)) return;
  const depth = history.state?.infoDepth;
  if (depth) {
    history.go(-depth);
  } else {
    history.replaceState(history.state, "", "#compressor");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}

export function InfoLinks({ active }: { active?: InfoPage }) {
  return (
    <nav className="info-links" aria-label="Site information">
      {pages.map(([id, label]) => (
        <a
          key={id}
          href={"#" + id}
          aria-current={active === id ? "page" : undefined}
          onClick={(event) => openInfo(event, id, active)}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

export function SiteInfo({ page }: { page: InfoPage }) {
  return (
    <main className="wrap info-page">
      <a className="info-back" href="#compressor" onClick={closeInfo}>
        ← Back to the compressor
      </a>
      <section aria-labelledby="info-title">
        <h1 id="info-title" tabIndex={-1}>
          {pages.find(([id]) => id === page)?.[1]}
        </h1>
        {page === "privacy" && (
          <>
            <h2>Your files</h2>
            <p>
              Essential processes selected files in your browser. The app does
              not upload your files or results, require an account, or keep a
              document history.
            </p>
            <p>
              Clearing or closing the app releases the queue. Saved files stay
              in your downloads. Original and compressed files can retain
              metadata. Check them before sharing.
            </p>
            <h2>Visiting this site</h2>
            <p>
              The online edition loads the app and fetches built-in examples
              when you choose Try sample. Essential has no app analytics.
              Cloudflare Pages serves the site and may process ordinary
              connection data such as your IP address. See{" "}
              <a href="https://www.cloudflare.com/privacypolicy/">
                Cloudflare’s privacy policy
              </a>
              .
            </p>
            <p>
              The standalone edition runs locally without contacting the site.
            </p>
          </>
        )}
        {page === "terms" && (
          <>
            <p>
              Use Essential with files you own or have permission to process.
              Keep your originals and check compressed copies before sharing,
              submitting, or archiving them.
            </p>
            <p>
              Compression can change quality, dimensions, and metadata. Some
              files cannot be reduced. Use trusted files. Essential cannot
              sanitize documents or guarantee a target size.
            </p>
            <p>
              The Essential source uses the{" "}
              <a href={repo + "/blob/main/LICENSE"}>ISC license</a>. Third-party
              components retain their own terms.
            </p>
          </>
        )}
        {page === "limits" && (
          <>
            <p>
              Essential accepts still JPG, PNG, WebP, and standard PDF files.
              Add up to 10 files, 50 MB per file, and 100 MB total.
            </p>
            <h2>Images and PDFs</h2>
            <p>
              Images can be up to 12,000 pixels per side and 24 megapixels, or
              12 megapixels for PNG. PDFs can contain up to 1,000 pages. Signed,
              password-protected, interactive, and unusually complex PDFs may be
              refused. If a large batch fails, try fewer files at a time.
            </p>
            <h2>Unchanged files and size targets</h2>
            <p>
              Essential keeps the original when it cannot make a useful
              reduction. Strict targets withhold oversized results. Approximate
              targets may offer a smaller copy marked Target missed. Including
              unchanged originals in batch downloads is optional.
            </p>
          </>
        )}
        {page === "support" && (
          <>
            <p>
              For a compression, download, or accessibility problem,{" "}
              <a href={repo + "/issues/new"}>open a GitHub issue</a>. Include
              your device, browser, file type, settings, and steps to reproduce
              the problem. Use a built-in sample or a synthetic file.
            </p>
            <p>
              GitHub issues are public. Keep personal files, private
              screenshots, and credentials out of reports.
            </p>
            <p>
              Report security concerns privately through{" "}
              <a href={repo + "/security/advisories/new"}>
                GitHub vulnerability reporting
              </a>
              .
            </p>
          </>
        )}
      </section>
      <InfoLinks active={page} />
    </main>
  );
}
