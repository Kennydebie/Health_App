const SOURCES = [
  { label: 'Voedingscentrum · rustig afvallen en wekelijks wegen', href: 'https://www.voedingscentrum.nl/afvallen-met-gezonde-voeding' },
  { label: 'Voedingscentrum · Schijf van Vijf, vernieuwd in 2026', href: 'https://www.voedingscentrum.nl/nl/gezond-eten-met-de-schijf-van-vijf.aspx' },
  { label: 'Voedingscentrum · eiwit bij krachttraining', href: 'https://www.voedingscentrum.nl/nl/service/vraag-en-antwoord/afvallen-en-gewicht/heb-je-extra-eiwit-proteine-nodig-voor-spierherstel-en-spiergroei-na-krachttraining-of-duursport' },
  { label: 'RIVM · Nederlandse voedingswaarden (NEVO)', href: 'https://www.rivm.nl/nederlands-voedingsstoffenbestand' },
];

export function PlanningGuide() {
  return (
    <details className="p73-card p73-evidence">
      <summary>Onderbouwing</summary>
      <p>Je energieverbruik en voedingswaarden zijn schattingen. Een rustig tempo van ongeveer 0,25–0,5 kg per week, gevarieerd eten en krachttraining vormen de basis. Je voortgang wordt over meerdere weken bekeken.</p>
      <p>Het plan let naast calorieën en eiwit op vezels, groente, fruit en afwisseling. Er mag iets lekkers bij: dat telt mee in je dagtotaal. Een wijziging op basis van je gewichtstrend verschijnt eerst als voorstel.</p>
      <ul>{SOURCES.map((source) => <li key={source.href}><a href={source.href} target="_blank" rel="noreferrer">{source.label}</a></li>)}</ul>
    </details>
  );
}
