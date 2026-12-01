// Shared header with the two pages: submitting a claim and reviewing saved claims.
// The page lives in the URL hash (#review, #review/12) so the browser's Back button works.
// The claim form stays mounted while hidden, so switching pages keeps what was typed.

import { useEffect, useState } from "react";
import App from "./App";
import ReviewClaims from "./ReviewClaims";

interface Page {
  name: "submit" | "review";
  claimId: number | null;
}

function readHash(): Page {
  const match = /^#review(?:\/(\d+))?$/.exec(window.location.hash);
  if (!match) return { name: "submit", claimId: null };
  return { name: "review", claimId: match[1] ? Number(match[1]) : null };
}

export default function AppShell() {
  const [page, setPage] = useState<Page>(readHash);

  useEffect(() => {
    const onHashChange = () => {
      setPage(readHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = (hash: string) => {
    window.location.hash = hash;
  };

  return (
    <>
      <header>
        <div className="header-inner">
          <div className="brand">
            <img src="/wsbc.png" alt="" />
            <h1>WorkSafeBC Mileage Claim Validator</h1>
          </div>
          <nav className="page-tabs" aria-label="Pages">
            <a href="#" aria-current={page.name === "submit" ? "page" : undefined}>
              Submit a claim
            </a>
            <a href="#review" aria-current={page.name === "review" ? "page" : undefined}>
              Review claims
            </a>
          </nav>
        </div>
      </header>

      <div hidden={page.name !== "submit"}>
        <App />
      </div>

      {page.name === "review" && (
        <ReviewClaims claimId={page.claimId} onNavigate={navigate} />
      )}
    </>
  );
}
