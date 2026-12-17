import type { Metadata } from "next";
import PianoPreview from "./piano-preview";
import BetaRequest from "./beta-request";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Muse · Private beta",
  description: "See the notes and chords in a piano recording as it plays. Request an invitation to Muse.",
};

export default function LandingPage() {
  return (
    <>
      <PianoPreview />
      <div className={styles.intro}>
        <h1>Piano, note by note.</h1>
        <p>Follow the notes and chords in your own piano recordings.</p>
        <BetaRequest />
      </div>
      <details className={styles.details}>
        <summary>About the beta</summary>
        <div>
          <p>Muse is invite only. We save your email to contact you about beta access. Requesting an invite doesn’t create an account.</p>
          <p>Hear Chopin’s <a className="underline" href="https://commons.wikimedia.org/wiki/File:Chopin_-_Ballade_No._1_in_G_minor,_Op._23_(Frank_Levy).flac">Ballade No. 1 in G minor</a>, performed by Frank Lévy. Public domain recording from Musopen.</p>
        </div>
      </details>
    </>
  );
}
