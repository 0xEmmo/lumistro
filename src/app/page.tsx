import ArrakeenAct from "@/components/cinema/ArrakeenAct";
import DesertHero from "@/components/cinema/DesertHero";
import RiderAct from "@/components/cinema/RiderAct";
import WorkAct from "@/components/cinema/WorkAct";
import styles from "@/components/cinema/cinema.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <DesertHero />
      <ArrakeenAct />
      <WorkAct />
      <RiderAct />
    </div>
  );
}
