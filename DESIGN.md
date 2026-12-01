# Project 75

Project 75 moet in een korte sessie drie vragen beantwoorden. Wat eet ik vandaag? Wat haal ik in huis? Hoe gaat het over meerdere weken? De interface helpt de gebruiker beslissen en geeft de details zodra die relevant zijn. De app rekent, plant en zoekt op de achtergrond. De gebruiker beoordeelt vervangingen, boodschappen en bestellingen via de bestaande acties.

De toon is warm en nuchter. Koken mag aanvoelen als iets waar je naar uitkijkt. Inzicht in gewicht en voedingsdoelen hoort rustig en feitelijk te zijn.

## Audit en richting

De oorspronkelijke startpagina gaf gewicht en statistieken de grootste plek. Twee hoofdingangen naar maaltijdplanning maakten de voorkeur voor automatisch plannen en handmatig bijwerken onduidelijk. Grote kaarten werden herhaald voor gerechten, boodschappen en instellingen. De assistent zweefde boven elk scherm, ook bij taken waar die geen rol speelde. De app had al afzonderlijke receptfoto’s, een Picnic-integratie met een goedkeuringsstap, opgeslagen menu’s en weektrends. Dat zijn de bouwstenen van het redesign.

| Richting | Sterk in | Aandachtspunt |
| --- | --- | --- |
| Redactioneel kookboek | Fotografie, duidelijke receptenhiërarchie en zin om te koken | Een groot beeld kan een handeling op mobiel te ver naar beneden duwen |
| Organisch welzijn | Warme kleuren, rustige uitleg en ruimte voor een langere trend | Een teveel aan begeleidende tekst voelt al snel als een gezondheidsprogramma |
| Minimalistische lifestyle-app | Compacte navigatie, duidelijke acties en makkelijk afvinken | Ieder scherm dezelfde vlakke lijst geven haalt de eigenheid uit eten en koken |

De gekozen richting is een kookboek met het ritme van een dagelijkse app. Vandaag krijgt één groot gerecht. Planning leest als een weekmenu. Boodschappen volgen de categorie van het product. Voortgang gebruikt een rustige tijdlijn en bewaart de voorspelling achter een keuze.

- Crouton plaatst de kookinstructie en bruikbare hoeveelheden samen. Project 75 haalt de actieve stap uit het volledige recept en houdt de afgemeten ingrediënten binnen bereik. [Apple over Crouton](https://developer.apple.com/news/?id=9x75y43e)
- Things gebruikt Vandaag voor directe aandacht en Komend voor planning. Project 75 heeft een dagmenu en een weeklint dat toont welke dagen al een menu hebben. [Things](https://culturedcode.com/things/features/)
- Gentler Streak geeft context aan verandering in plaats van alleen een losse uitslag te tonen. Project 75 houdt afzonderlijke metingen, de gewichtstrend en de berekende planningslijn herkenbaar. [Gentler Streak door NUUKE](https://nuuke.us/works/gentler-streak)
- Kitchen Stories verbindt fotografie, bereidingsstappen en de boodschappen uit hetzelfde recept. Die samenhang bepaalt welke afbeelding en hoeveelheden Project 75 toont. [Kitchen Stories](https://apps.apple.com/us/app/kitchen-stories-easy-recipes/id771068291)
- In feedback op gegenereerde interfaces keren overmatig afgeronde blokken, decoratieve iconen en dezelfde compositie terug. De eigen compositie van Vandaag, de keukenweergave en de winkellijst moet ook zonder het woordmerk herkenbaar blijven. [Discussie op r/UI_Design](https://www.reddit.com/r/UI_Design/comments/1tvb91q/ai_fatigue_from_seeing_same_designs/)

## Systeem

De gedeelde tokens staan in `src/design-system.css`. De interface volgt de thema-instelling van het profiel en ondersteunt de systeemvoorkeur.

| Gebruik | Token | Licht | Donker |
| --- | --- | --- | --- |
| Achtergrond | `--bg` | `#F7F5EE` | `#1D2620` |
| Inhoud en dialoog | `--surface` | `#FFFDF7` | `#263129` |
| Neutrale groep | `--surface-2` | `#EEEEE4` | `#2D3A31` |
| Hoofdtekst | `--text` | `#252D25` | `#F8F2E7` |
| Neventekst | `--muted` | `#535E53` | `#C0CDBF` |
| Actie | `--accent` | `#304E3C` | `#B6D2B7` |
| Tekst op actie | `--p75-on-accent` | `#FFFDF7` | `#1E3023` |
| Saliegroep | `--p75-sage` | `#E7ECDF` | `#35463A` |
| Zandgroep | `--p75-sand` | `#F0E9DA` | `#343129` |
| Warm accent | `--p75-terracotta` | `#965036` | `#EDB391` |

- **Typografie** zet Fraunces in voor de groet, het uitgelichte gerecht en enkele paginatitels. DM Sans draagt de navigatie, ingrediënten, formulieren en controletekst. Gebruik cijferbreedtes die gelijk blijven voor voedingswaarden, bedragen en wegingen. Beide variabele lettertypen worden lokaal geleverd met hun OFL-licentie. [Fraunces](https://github.com/google/fonts/tree/main/ofl/fraunces) [DM Sans](https://github.com/google/fonts/tree/main/ofl/dmsans)
- **Ruimte** volgt 4, 8, 12, 16, 24, 32, 48 en 64 px. De inhoud krijgt flexibele zijmarges en heeft op bureauformaat een maximale breedte. Titel, foto en actierij vormen samen één compositie. De rest gebruikt normale leesvolgorde en scheidingslijnen.
- **Randen en hoogte** gebruiken afgeronde hoeken rond samenhangende vlakken. Hoofdknoppen hebben een straal van 9 px, de basis voor rustige inhoudsvlakken is 12 px. Gebruik schaduw voor lagen die boven de pagina liggen, zoals een dialoog. Gebruik een rustige lijn bij receptenrijen, geldbedragen en afvinkgroepen.
- **Acties** heten naar hun uitkomst, zoals ‘Bekijk recept’, ‘Volgende stap’, ‘Bekijk wijzigingen’ en ‘Opslaan’. Geef één handeling visueel voorrang. Maak selectie zichtbaar met kleur én een lijn, vink of tekst. Bij fout of bezigheid blijft de handeling herkenbaar en staat de reden dichtbij.
- **Beweging** gebruikt korte feedback rond 140–200 ms voor zichtbare toestandswisselingen. De navigatie springt direct naar de nieuwe pagina. Volg `prefers-reduced-motion` voor animaties en overgangen.
- **Toegankelijkheid** vraagt minimaal WCAG AA-contrast voor tekst en belangrijke bediening, zichtbare toetsenbordfocus, aanraakdoelen van circa 44 px voor de dagelijkse handelingen en een tabvolgorde die overeenkomt met de leesvolgorde. Gebruik benoemde navigatie, automatische focus in dialoogvensters en focusherstel na sluiten. Zorg dat een grafiek ook een tekstuele samenvatting heeft. Communiceer fouten en voltooiing met tekst en voeg een live status toe als de verandering anders gemist kan worden.

## Beeldgebruik

Gebruik `PlannerImage` voor recepten, ingrediënten en producten. Een receptfoto moet overeenkomen met de inhoud van het recept. Gebruik de bestaande exacte receptkoppeling en houd de identiteit van de hoofdcomponenten, portie en bereiding zichtbaar. Een eigen foto of rechtmatig bruikbare bronafbeelding kan dezelfde rol innemen als de inhoud klopt. Fotografie voelt als daglicht, eetbare porties en herkenbare bereiding.

Het grote beeld op Vandaag wordt gericht geladen. Beelden lager op de pagina laden uitgesteld. De vaste verhouding houdt de lay-out stabiel. Lokale en bestaande servercachepaden blijven bruikbaar. Onderdelen zonder afbeelding krijgen een rustig categorie-icoon. Het bestaande sfeerbeeld verschijnt bij de kennismaking met het lege menu. Gebruik de bestaande productbron waar een bruikbare afbeelding beschikbaar is en behoud de bestaande eenmalig gegenereerde productbeelden. Iedere nieuwe externe bron moet geschikt zijn voor het toegestane gebruik.

## Navigatie en vaste handelingen

Op mobiel staan Vandaag, Menu, Boodschappen, Voortgang en Instellingen aan de onderkant. Het bureaublad gebruikt dezelfde volgorde in een horizontale kop. Op Voedingsplan zijn de automatisch samengestelde week en het handmatig bewerken van het plan bereikbaar via dezelfde hoofdingang. Voorkeuren zijn later aanpasbaar via planning of instellingen. De assistent opent bewust vanuit het menu.

- **Het dagmenu** begint met het eerstvolgende geplande gerecht en toont tijd, portie en voedingswaarden. Bekijk het recept of vervang het gerecht. De compacte daglijst blijft de plek om gegeten porties vast te leggen.
- **Koken per stap** houdt de instructie en de relevante hoeveelheden bij elkaar. De stappen hebben grote knoppen. De volledige ingrediëntenlijst blijft beschikbaar. Stapnummer en portiegrootte volgen het geopende recept.
- **Afvinken in de winkel** geeft elke categorie een voortgang en klapt een complete categorie compact dicht. Heropenen en uitvinken blijven direct bereikbaar. De vinkjes horen bij dit apparaat, account, plan en deze verpakkingskeuze. Aankoopstatus komt uit de bestaande Picnic-stroom.
- **De langere lijn** zet een meting in context met de bestaande trendberekening, weekfeiten en een voorgesteld weegmoment. De datum uit de voorspelling krijgt een eigen label en verschijnt pas als de gebruiker die opent.

## Tekst en uitzonderingen

Schrijf in korte Nederlandse zinnen. Noem de handeling en de eerstvolgende stap. Gebruik bijvoorbeeld ‘Koppel Picnic opnieuw’ voor een verlopen verbinding, ‘Opnieuw verbinden’ bij offline werken en ‘Plan mijn maaltijden’ bij een leeg menu. Vermeld de afkomst van prijzen en leg het verschil uit tussen geplande en gegeten voeding, tussen afvinken en bestellen, en tussen gemeten waarden en een verwachting.

Een herkenbaar product ontstaat uit een vaste inhoudelijke hiërarchie. Gebruik fotografie als inhoud, één kop per onderwerp, labels voor betekenisvolle toestanden en witruimte waar bestaande informatie al voldoende is. Houd achtergrond, badges, illustratie en beweging in dienst van een dagelijkse handeling. Maak het verschil tussen pagina’s zichtbaar in hun ordening. Voeg lege ruimte, glaseffecten, statistiektegels en algemene motiverende teksten alleen toe wanneer ze een concrete taak aantoonbaar helpen.

## Ontwerpevaluatie

De beoordeling is gebaseerd op de lokaal gerenderde app met een ingevuld profiel, recepten, voorbeeldproducten en meetgeschiedenis. De schaal loopt van 1 tot 10. De cijfers geven mijn oordeel over deze ontwerpversie weer.

| Onderdeel | Score | Observatie |
| --- | ---: | --- |
| Visuele identiteit | 9 | Het grote gerecht, de serifkoppen en het saliegroen geven Vandaag een herkenbare compositie. |
| Originaliteit | 8 | Dagmenu, weeklint en afvinklijst gebruiken een eigen ordening. De secundaire schermen volgen bestaande patronen. |
| Visuele hiërarchie | 9 | Receptacties, de actuele boodschappenstap en de langeretermijntrend komen op hun eigen scherm eerst. |
| Gebruiksgemak | 8 | Eten registreren, vervangen en koken hebben directe ingangen. Mand en bezorging vragen de bestaande controles. |
| Mobiele ervaring | 8 | Vier geteste breedtes van 320 tot 1440 px, compacte hoofdnavigatie en een vaste boodschappenactie op mobiel. Lange formulieren vragen nog scrollen. |
| Typografie | 9 | Fraunces maakt belangrijke titels herkenbaar. DM Sans houdt de lijst en bediening leesbaar. |
| Fotografie | 8 | Exacte beelden voor beschikbare recepten en herkenbare kadrering. Nieuwe recepten kunnen tijdelijk een icoon tonen. |
| Consistentie | 8 | De hoofdschermen delen kleur, knoppen en afstand. Oudere logboek-, trainings- en beheeronderdelen hebben nog een andere dichtheid. |
| Toegankelijkheid | 8 | Zichtbare focus, grotere primaire aanraakdoelen, toetsenbordbediening in de kookstand en gereduceerde beweging. Er is lokaal getest met toetsenbord en Chromium. |
| Prestaties | 7 | Lokale variabele lettertypen, uitgesteld laden van afbeeldingen en schermbundels per route. Buiten de lokale browser ontbreekt een meting met echte netwerkcondities. |
| Interactiekwaliteit | 8 | Vervangen werkt direct, koken onthoudt de stap en afvinken kan ongedaan worden gemaakt. |
| Emotionele aantrekkingskracht | 8 | Eten is de eerste indruk. Wegen en doelen zitten in een rustigere laag. Gebruik over langere tijd is nog niet onderzocht. |
| Functionele volledigheid | 8 | De dagelijkse schermen gebruiken de bestaande app-acties, planner en gegevens. De boodschappenstroom is in de demo-omgeving gecontroleerd. |

De voornaamste verbeterpunten liggen in de oudere nevenfuncties en de tijd tussen het ontdekken van een recept en het beschikbaar komen van de juiste foto. Gebruik in Firefox, Safari en met schermlezers vraagt nog een aparte controle. De lokale beoordeling gebruikt de Picnic-demo. Live koppelingen, werkelijke bestellingen en geplande productietaken vallen buiten deze controle.

## Verificatie

- De productiebuild, ESLint en 377 Vitest-tests zijn geslaagd.
- Chromium is gecontroleerd op 320, 390, 820 en 1440 px, met aanvullende tabletcontrole op 768 px bij boodschappen. De geteste hoofdschermen hadden geen horizontale overloop. De kookstand is in licht en donker bekeken.
- De lokale browsersessie controleerde het maken en wisselen van een maaltijd, geplande en bevestigde voeding, een weging opslaan, voorkeuren bewerken, de aanmeldingstoegang bij een verlopen sessie en de weergave zonder receptfoto.
- Met de Picnic-demo zijn productwissels, afvinken, behoud van vinkjes na herladen, prijsweergave, mandjevoorvertoning, expliciete synchronisatie, een tweede controle zonder duplicaten en een voorbeeldtijdvak doorlopen.
- De bestaande Playwright-route in `e2e/primary-journey.spec.ts` gebruikt oude navigatielabels en een accountreset. De browsercontroles hierboven gebruikten een afzonderlijke lokale testomgeving met fictieve gegevens.
