import { HashRouter, Link, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import Admin from "./pages/Admin";
import CaseDetail from "./pages/CaseDetail";
import Cases from "./pages/Cases";
import EvidenceDetail from "./pages/EvidenceDetail";
import Home from "./pages/Home";
import Inbox from "./pages/Inbox";
import Register from "./pages/Register";
import Report from "./pages/Report";
import Verify from "./pages/Verify";
import { Web3Provider } from "./web3/Web3Context";

/** HashRouter (#/path) works on any static host (GitHub Pages, Vercel) without server rewrites. */
export default function App() {
  return (
    <Web3Provider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="verify" element={<Verify />} />
            <Route path="cases" element={<Cases />} />
            <Route path="cases/:id" element={<CaseDetail />} />
            <Route path="register" element={<Register />} />
            <Route path="evidence/:id" element={<EvidenceDetail />} />
            <Route path="inbox" element={<Inbox />} />
            <Route path="admin" element={<Admin />} />
            <Route path="report/:id" element={<Report />} />
            <Route
              path="*"
              element={
                <p>
                  Page not found. <Link to="/">Back home</Link>
                </p>
              }
            />
          </Route>
        </Routes>
      </HashRouter>
    </Web3Provider>
  );
}
