import SmoothScroll from "@/components/SmoothScroll";
import Nav from "@/components/Nav";
import Cursor from "@/components/Cursor";
import Reveals from "@/components/Reveals";
import Footer from "@/components/Footer";

/** The portfolio's own chrome. The design variations under /variations render without it. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <SmoothScroll />
      <Nav />
      <main id="main">{children}</main>
      <Footer />
      <Cursor />
      <Reveals />
    </>
  );
}
