import { MuseMark } from "../../src/features/study/study-icons";
import styles from "./landing.module.css";

export default function MarketingLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>
          <MuseMark /> Muse
        </span>
        <span className={styles.beta}>Beta</span>
      </header>
      <main className={styles.hero}>{children}</main>
    </div>
  );
}
