import type { Recipe, RecipeIngredient } from '../../types/project73';

/**
 * Food-planner recipe library: varied international dishes with the metadata the variety engine
 * needs (cuisine, flavours, main protein, carb base, complexity, mealprep yield).
 *
 * These are the app's own basic recipes, written for this app. They are NOT copied from, or
 * attributed to, an online source, so they carry no sourceUrl. Recipes found online by the
 * Recipe Discovery module keep the real URL of the page they came from.
 * Amounts are per serving, raw/dry weight, in each ingredient's unit.
 */
const i = (ingredientId: string, amount: number, optional = false): RecipeIngredient => optional ? { ingredientId, amount, optional } : { ingredientId, amount };

type Def = Omit<Recipe, 'source'>;

const defs: Def[] = [
  // ───────────────────────── Avondeten ─────────────────────────
  {
    id: 'fp_zalm_citroen_orzo', name: 'Mediterrane zalm met citroen, kruiden en orzo', slots: ['dinner'], prepMinutes: 12, totalMinutes: 25, method: 'oven', batchFriendly: false, tags: ['vis', 'eiwitrijk'],
    cuisine: 'mediterraan', flavors: ['citrus', 'kruiden', 'fris'], mainProtein: 'zalmfilet', carbBase: 'orzo', complexity: 'quick',
    ingredients: [i('zalmfilet', 125), i('orzo', 60), i('courgette', 150), i('tomaat', 100), i('citroen', 0.5), i('verse_peterselie', 5), i('olijfolie', 5), i('knoflook', 3), i('oregano', 1)],
    steps: ['Verwarm de oven op 200 °C. Snijd courgette en tomaat in stukjes, meng met de helft van de olie, knoflook en oregano en rooster 10 minuten.', 'Kook intussen de orzo 9 minuten in ruim water met zout.', 'Leg de zalm op de groenten, rasp de citroenschil erover en bak 12 minuten mee.', 'Schep de orzo om met citroensap, peterselie en de rest van de olie. Serveer met de zalm en groenten.'],
  },
  {
    id: 'fp_zalm_dragon_mosterd', name: 'Zalm met romige dragon-mosterdsaus, krieltjes en sperziebonen', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: false, tags: ['vis', 'romig'],
    cuisine: 'frans', flavors: ['romig', 'kruiden', 'hartig'], mainProtein: 'zalmfilet', carbBase: 'krieltjes', complexity: 'quick',
    ingredients: [i('zalmfilet', 125), i('krieltjes', 200), i('sperziebonen', 150), i('creme_fraiche_light', 40), i('dijonmosterd', 8), i('dragon', 1), i('citroen', 0.25), i('olijfolie', 3)],
    steps: ['Kook de krieltjes 15 minuten; kook de sperziebonen de laatste 7 minuten mee.', 'Bak de zalm 3–4 minuten per kant in een pan met de olie en houd warm.', 'Roer crème fraîche, mosterd, dragon en een scheut citroensap door in dezelfde pan en laat even warm worden.', 'Schep de saus over de zalm en serveer met krieltjes en bonen.'],
  },
  {
    id: 'fp_zalm_taco', name: 'Mexicaanse zalmtaco’s met mango-avocadosalsa en limoenyoghurt', slots: ['dinner'], prepMinutes: 18, totalMinutes: 20, method: 'pan', batchFriendly: false, tags: ['vis', 'fris'],
    cuisine: 'mexicaans', flavors: ['fris', 'pittig', 'citrus'], mainProtein: 'zalmfilet', carbBase: 'volkoren_wraps', complexity: 'quick',
    ingredients: [i('zalmfilet', 125), i('volkoren_wraps', 2), i('mango', 80), i('avocado', 0.25), i('limoen', 0.5), i('ui', 20), i('verse_koriander', 5), i('griekse_yoghurt', 50), i('sla', 30), i('chilipoeder', 1), i('komijn', 1)],
    steps: ['Bestrooi de zalm met chilipoeder, komijn en zout en bak 3 minuten per kant. Trek in grove stukken.', 'Snijd mango, avocado en ui fijn en meng met koriander en de helft van het limoensap.', 'Roer de yoghurt los met de rest van het limoensap.', 'Verwarm de wraps kort in een droge pan en vul met sla, zalm, salsa en limoenyoghurt.'],
  },
  {
    id: 'fp_zalm_groente_kruidenyoghurt', name: 'Zalm met geroosterde groenten en kruidenyoghurt', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'oven', batchFriendly: false, tags: ['vis', 'ovenschotel'],
    cuisine: 'mediterraan', flavors: ['fris', 'kruiden'], mainProtein: 'zalmfilet', carbBase: 'zoete_aardappel', complexity: 'normal',
    ingredients: [i('zalmfilet', 125), i('zoete_aardappel', 150), i('paprika', 100), i('courgette', 100), i('ui', 50), i('griekse_yoghurt', 75), i('verse_dille', 5), i('citroen', 0.25), i('knoflook', 2), i('olijfolie', 5), i('paprikapoeder', 1)],
    steps: ['Verwarm de oven op 210 °C. Snijd zoete aardappel, paprika, courgette en ui in stukken en meng met olie, paprikapoeder, peper en zout.', 'Rooster 20 minuten. Leg dan de zalm erbij en bak nog 12 minuten.', 'Meng de yoghurt met fijngehakte dille, geperste knoflook en citroensap.', 'Serveer de zalm en groenten met een flinke lepel kruidenyoghurt.'],
  },
  {
    id: 'fp_zalm_kruidencouscous', name: 'Zalm met frisse kruidencouscous, komkommer en feta', slots: ['dinner'], prepMinutes: 15, totalMinutes: 20, method: 'pan', batchFriendly: false, tags: ['vis', 'fris'],
    cuisine: 'midden_oosters', flavors: ['fris', 'kruiden', 'citrus'], mainProtein: 'zalmfilet', carbBase: 'couscous', complexity: 'quick',
    ingredients: [i('zalmfilet', 125), i('couscous', 60), i('komkommer', 80), i('tomaat', 80), i('verse_peterselie', 8), i('feta', 20), i('citroen', 0.5), i('olijfolie', 5), i('sumak', 1, true)],
    steps: ['Giet heet water of bouillon over de couscous (1:1), dek af en laat 5 minuten wellen.', 'Bak de zalm 3–4 minuten per kant.', 'Snijd komkommer, tomaat en peterselie fijn en schep met citroensap en olie door de couscous.', 'Verkruimel de feta erover, bestrooi eventueel met sumak en serveer met de zalm.'],
  },
  {
    id: 'fp_steak_chimichurri', name: 'Biefstuk met chimichurri, geroosterde krieltjes en broccoli', slots: ['dinner'], prepMinutes: 15, totalMinutes: 30, method: 'pan', batchFriendly: false, tags: ['vlees', 'eiwitrijk'],
    cuisine: 'internationaal', flavors: ['kruiden', 'fris', 'hartig'], mainProtein: 'biefstuk', carbBase: 'krieltjes', complexity: 'quick',
    ingredients: [i('biefstuk', 150), i('krieltjes', 200), i('broccoli', 150), i('verse_peterselie', 10), i('knoflook', 3), i('oregano', 1), i('chilivlokken', 1), i('balsamico', 5), i('olijfolie', 8)],
    steps: ['Halveer de krieltjes en rooster ze 20 minuten in de airfryer of oven (200 °C) met een beetje olie.', 'Hak peterselie en knoflook fijn en meng met oregano, chilivlokken, azijn, de rest van de olie en zout: dat is de chimichurri.', 'Kook of stoom de broccoli 5 minuten.', 'Bak de biefstuk op hoog vuur 2–3 minuten per kant, laat 3 minuten rusten en snijd in plakken. Schep de chimichurri erover.'],
  },
  {
    id: 'fp_steak_frites', name: 'Steak frites met béarnaise en frisse salade', slots: ['dinner'], prepMinutes: 10, totalMinutes: 25, method: 'airfryer', batchFriendly: false, tags: ['vlees', 'comfort'],
    cuisine: 'frans', flavors: ['hartig', 'romig'], mainProtein: 'biefstuk', carbBase: 'ovenfriet', complexity: 'quick', treat: true,
    ingredients: [i('biefstuk', 160), i('ovenfriet', 175), i('bearnaise', 30), i('sla', 50), i('tomaat', 80), i('dijonmosterd', 3), i('olijfolie', 4)],
    steps: ['Bak de friet in de airfryer of oven volgens de verpakking.', 'Bak de biefstuk op hoog vuur 2–3 minuten per kant en laat rusten.', 'Meng sla en tomaat met een dressing van olie en mosterd.', 'Serveer met een lepel béarnaise. Dit is je vrije maaltijd van de week: genieten!'],
  },
  {
    id: 'fp_bulgogi_steak', name: 'Koreaanse bulgogi-biefstuk met rijst, bimi en snelle komkommerpickle', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: false, tags: ['vlees', 'rijst'],
    cuisine: 'koreaans', flavors: ['umami', 'zoetzuur', 'pittig'], mainProtein: 'biefstuk', carbBase: 'rijst', complexity: 'quick',
    ingredients: [i('biefstuk', 140), i('rijst', 55), i('bimi', 100), i('komkommer', 100), i('sojasaus', 15), i('honing', 5), i('gember', 5), i('knoflook', 3), i('chilivlokken', 1), i('balsamico', 5)],
    steps: ['Kook de rijst. Snijd de komkommer in dunne plakjes en meng met azijn en een snuf zout.', 'Snijd de biefstuk in dunne reepjes en meng met sojasaus, honing, geraspte gember, knoflook en chilivlokken.', 'Bak de bimi 4 minuten en houd apart. Bak het vlees op hoog vuur 2 minuten.', 'Serveer met rijst, bimi en de pickle.'],
  },
  {
    id: 'fp_kip_souvlaki', name: 'Kipsouvlaki met tzatziki, pita en Griekse salade', slots: ['dinner'], prepMinutes: 20, totalMinutes: 30, method: 'grill', batchFriendly: false, tags: ['kip', 'fris'],
    cuisine: 'grieks', flavors: ['fris', 'kruiden', 'citrus'], mainProtein: 'kipfilet', carbBase: 'pita', complexity: 'quick',
    ingredients: [i('kipfilet', 150), i('pita', 1), i('tzatziki', 50), i('tomaat', 100), i('komkommer', 100), i('ui', 20), i('feta', 20), i('olijven', 10, true), i('oregano', 1), i('citroen', 0.5), i('olijfolie', 5)],
    steps: ['Snijd de kip in blokjes en meng met citroensap, oregano, olie, peper en zout. Laat 10 minuten staan.', 'Rijg aan spiesjes of bak in een grillpan 8–10 minuten tot gaar.', 'Snijd tomaat, komkommer en ui in stukken en verkruimel de feta erover.', 'Rooster de pita kort en serveer met kip, salade en tzatziki.'],
  },
  {
    id: 'fp_kip_shoarma_bloemkool', name: 'Ovenshoarma van kippendij met geroosterde bloemkool en tahinyoghurt', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'oven', batchFriendly: true, yieldServings: 2, tags: ['kip', 'ovenschotel'],
    cuisine: 'midden_oosters', flavors: ['kruidig', 'aards'], mainProtein: 'kippendij', carbBase: 'kikkererwten', complexity: 'normal',
    ingredients: [i('kippendij', 150), i('bloemkool', 200), i('kikkererwten', 80), i('griekse_yoghurt', 50), i('tahin', 10), i('citroen', 0.25), i('komijn', 1), i('paprikapoeder', 1), i('kurkuma', 1), i('knoflook', 3), i('verse_peterselie', 5), i('olijfolie', 5)],
    steps: ['Verwarm de oven op 220 °C. Meng kip, bloemkoolroosjes en uitgelekte kikkererwten met olie, komijn, paprika, kurkuma, knoflook en zout.', 'Rooster 25–30 minuten tot de kip gaar en de bloemkool goudbruin is.', 'Roer yoghurt, tahin en citroensap glad met een scheutje water.', 'Bestrooi met peterselie en serveer met de tahinyoghurt. Extra portie? Morgen lekker als lunch.'],
  },
  {
    id: 'fp_kip_dragon_champignon', name: 'Romige kip met dragon, champignons en volkoren pasta', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'one_pan', batchFriendly: false, tags: ['kip', 'romig'],
    cuisine: 'frans', flavors: ['romig', 'kruiden'], mainProtein: 'kipfilet', carbBase: 'volkoren_pasta', complexity: 'quick',
    ingredients: [i('kipfilet', 140), i('volkoren_pasta', 70), i('champignons', 125), i('creme_fraiche_light', 40), i('spinazie', 50), i('ui', 50), i('dragon', 1), i('bouillon', 3), i('parmezaan', 5)],
    steps: ['Kook de pasta.', 'Bak de kipblokjes 5 minuten, voeg ui en champignons toe en bak 4 minuten mee.', 'Roer crème fraîche, een scheutje bouillon en dragon erdoor; laat 2 minuten zacht koken. Schep de spinazie erdoor.', 'Meng met de pasta en bestrooi met Parmezaan.'],
  },
  {
    id: 'fp_kip_marokkaans', name: 'Marokkaanse kip met ras el hanout, kikkererwten en couscous', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'one_pan', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['kip', 'mealprep'],
    cuisine: 'noord_afrikaans', flavors: ['kruidig', 'zoetzuur', 'aards'], mainProtein: 'kippendij', carbBase: 'couscous', complexity: 'normal',
    ingredients: [i('kippendij', 150), i('kikkererwten', 80), i('tomatenblokjes', 120), i('courgette', 100), i('ui', 60), i('couscous', 50), i('ras_el_hanout', 2), i('honing', 3), i('citroen', 0.25), i('verse_koriander', 5), i('olijfolie', 4)],
    steps: ['Bak de kip in stukken met ui in een braadpan 5 minuten.', 'Voeg ras el hanout, courgette, tomatenblokjes, kikkererwten en honing toe en stoof 20 minuten zacht.', 'Wel de couscous met heet water.', 'Maak af met citroensap en koriander. Extra porties vries je zonder couscous in.'],
  },
  {
    id: 'fp_kip_tikka', name: 'Kip tikka uit de oven met geroosterde bloemkool en limoenyoghurt', slots: ['dinner'], prepMinutes: 15, totalMinutes: 35, method: 'oven', batchFriendly: false, tags: ['kip', 'kruidig'],
    cuisine: 'indiaas', flavors: ['kruidig', 'romig', 'pittig'], mainProtein: 'kipfilet', carbBase: 'volkoren_wraps', complexity: 'normal',
    ingredients: [i('kipfilet', 150), i('bloemkool', 200), i('griekse_yoghurt', 90), i('tomatenpuree', 15), i('garam_masala', 2), i('kurkuma', 1), i('gember', 5), i('knoflook', 3), i('volkoren_wraps', 1), i('limoen', 0.25)],
    steps: ['Meng de helft van de yoghurt met tomatenpuree, garam masala, kurkuma, gember, knoflook en zout. Hussel de kipblokjes erdoor.', 'Rooster kip en bloemkoolroosjes 20–25 minuten op 220 °C.', 'Roer de rest van de yoghurt los met limoensap en zout.', 'Verwarm de wrap als chapati en serveer alles samen.'],
  },
  {
    id: 'fp_kip_pesto_gnocchi', name: 'Kip-pesto traybake met gnocchi, tomaatjes en mozzarella', slots: ['dinner'], prepMinutes: 10, totalMinutes: 30, method: 'oven', batchFriendly: false, tags: ['kip', 'ovenschotel'],
    cuisine: 'italiaans', flavors: ['kruiden', 'hartig'], mainProtein: 'kipfilet', carbBase: 'gnocchi', complexity: 'quick',
    ingredients: [i('kipfilet', 140), i('gnocchi', 150), i('tomaat', 100), i('courgette', 150), i('pesto', 15), i('mozzarella_light', 30), i('verse_basilicum', 3, true)],
    steps: ['Verwarm de oven op 210 °C.', 'Meng kipblokjes, gnocchi, tomaatjes en courgette met de pesto op een bakplaat.', 'Rooster 20 minuten, scheur de mozzarella erover en bak nog 5 minuten.', 'Garneer eventueel met basilicum.'],
  },
  {
    id: 'fp_mexicaanse_ovenschotel', name: 'Mexicaanse ovenschotel met kip, zwarte bonen en zoete aardappel', slots: ['dinner'], prepMinutes: 15, totalMinutes: 45, method: 'oven', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['kip', 'mealprep', 'ovenschotel'],
    cuisine: 'mexicaans', flavors: ['rokerig', 'pittig'], mainProtein: 'kipfilet', carbBase: 'zoete_aardappel', complexity: 'normal',
    ingredients: [i('kipfilet', 130), i('zwarte_bonen', 80), i('zoete_aardappel', 150), i('paprika', 100), i('tomatenblokjes', 100), i('mais', 40), i('kaas_30', 20), i('griekse_yoghurt', 40), i('limoen', 0.25), i('gerookte_paprika', 1), i('komijn', 1), i('chilipoeder', 1)],
    steps: ['Verwarm de oven op 200 °C. Snijd zoete aardappel in kleine blokjes en rooster 10 minuten voor.', 'Bak de kip met de specerijen, voeg paprika, tomaat, bonen en maïs toe.', 'Schep alles in een ovenschaal met de zoete aardappel, strooi de kaas erover en bak 20 minuten.', 'Serveer met limoenyoghurt. Laat extra porties afkoelen en vries ze in.'],
  },
  {
    id: 'fp_georgische_kip', name: 'Georgische kip met walnoot-knoflooksaus en bulgur-salade', slots: ['dinner'], prepMinutes: 25, totalMinutes: 45, method: 'pan', batchFriendly: false, tags: ['kip', 'avontuurlijk'],
    cuisine: 'georgisch', flavors: ['aards', 'kruidig', 'romig'], mainProtein: 'kippendij', carbBase: 'bulgur', complexity: 'adventurous',
    ingredients: [i('kippendij', 150), i('walnoten', 15), i('knoflook', 4), i('verse_koriander', 6), i('gemalen_koriander', 1), i('paprikapoeder', 1), i('bulgur', 50), i('komkommer', 80), i('tomaat', 80), i('griekse_yoghurt', 30), i('balsamico', 3)],
    steps: ['Bak de kip 12–15 minuten tot gaar en goudbruin.', 'Maal walnoten, knoflook, gemalen koriander, paprika, yoghurt en een scheutje water tot een romige saus; breng op smaak met azijn en zout.', 'Wel de bulgur en meng met komkommer, tomaat en verse koriander.', 'Schep de walnootsaus over de kip. Een klassieker uit de Georgische keuken (satsivi-stijl), in een snellere versie.'],
  },
  {
    id: 'fp_garnalen_ajillo', name: 'Spaanse knoflookgarnalen met chorizo, paprika en geroosterde krieltjes', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: false, tags: ['vis', 'pittig'],
    cuisine: 'spaans', flavors: ['pittig', 'rokerig', 'hartig'], mainProtein: 'garnalen', carbBase: 'krieltjes', complexity: 'quick',
    ingredients: [i('garnalen', 150), i('chorizo', 15), i('krieltjes', 200), i('paprika', 100), i('spinazie', 50), i('knoflook', 5), i('gerookte_paprika', 1), i('chilivlokken', 1), i('verse_peterselie', 5), i('olijfolie', 6)],
    steps: ['Rooster de gehalveerde krieltjes 20 minuten in de airfryer of oven.', 'Bak de chorizo in reepjes 2 minuten in een pan, voeg paprika toe en bak 3 minuten.', 'Voeg knoflook, gerookte paprika, chilivlokken en garnalen toe; bak 3 minuten tot de garnalen roze zijn. Schep de spinazie erdoor.', 'Bestrooi met peterselie en serveer met de krieltjes.'],
  },
  {
    id: 'fp_garnalen_orzo_feta', name: 'Griekse garnalen-orzo met tomaat en feta uit de oven', slots: ['dinner'], prepMinutes: 10, totalMinutes: 30, method: 'oven', batchFriendly: false, tags: ['vis', 'eenpans'],
    cuisine: 'grieks', flavors: ['fris', 'hartig', 'kruiden'], mainProtein: 'garnalen', carbBase: 'orzo', complexity: 'quick',
    ingredients: [i('garnalen', 140), i('orzo', 60), i('tomatenblokjes', 120), i('spinazie', 60), i('feta', 25), i('knoflook', 3), i('oregano', 1), i('citroen', 0.25)],
    steps: ['Verwarm de oven op 200 °C.', 'Meng orzo, tomatenblokjes, 150 ml heet water, knoflook en oregano in een ovenschaal en bak 15 minuten.', 'Roer spinazie en garnalen erdoor, verkruimel de feta erover en bak nog 8 minuten.', 'Maak af met citroenrasp.'],
  },
  {
    id: 'fp_kabeljauw_provencaals', name: 'Kabeljauw met provençaalse groenten, olijven en kruidenaardappelen', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'oven', batchFriendly: false, tags: ['vis', 'ovenschotel'],
    cuisine: 'frans', flavors: ['kruiden', 'fris'], mainProtein: 'kabeljauw', carbBase: 'aardappelen', complexity: 'normal',
    ingredients: [i('kabeljauw', 160), i('aardappelen', 200), i('courgette', 100), i('paprika', 100), i('tomaat', 100), i('olijven', 15), i('tijm', 1), i('rozemarijn', 1), i('olijfolie', 6)],
    steps: ['Verwarm de oven op 210 °C. Snijd aardappelen in partjes en rooster 15 minuten met olie, rozemarijn en zout.', 'Voeg courgette, paprika, tomaat, olijven en tijm toe en rooster 10 minuten.', 'Leg de kabeljauw erop en bak 10–12 minuten tot hij net gaar is.', 'Besprenkel met een beetje olie en serveer.'],
  },
  {
    id: 'fp_kabeljauw_kokos', name: 'Thaise kabeljauwcurry met kokos, sperziebonen en limoen', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'one_pan', batchFriendly: false, tags: ['vis', 'rijst'],
    cuisine: 'thais', flavors: ['romig', 'pittig', 'citrus'], mainProtein: 'kabeljauw', carbBase: 'rijst', complexity: 'quick',
    ingredients: [i('kabeljauw', 160), i('kokosmelk_light', 100), i('sperziebonen', 120), i('paprika', 80), i('rijst', 45), i('kerrie', 2), i('gember', 5), i('limoen', 0.5), i('verse_koriander', 5)],
    steps: ['Kook de rijst.', 'Fruit gember en kerrie 1 minuut, voeg kokosmelk, sperziebonen en paprika toe en kook 6 minuten.', 'Leg de vis in stukken in de saus en laat 5 minuten zacht garen.', 'Maak af met limoensap en koriander.'],
  },
  {
    id: 'fp_kabeljauw_dille_erwten', name: 'Kabeljauw met dille-citroen, erwtenpuree en krieltjes', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: false, tags: ['vis', 'fris'],
    cuisine: 'scandinavisch', flavors: ['fris', 'kruiden', 'citrus'], mainProtein: 'kabeljauw', carbBase: 'krieltjes', complexity: 'quick',
    ingredients: [i('kabeljauw', 170), i('erwten', 120), i('krieltjes', 200), i('griekse_yoghurt', 40), i('verse_dille', 5), i('citroen', 0.5), i('olijfolie', 4)],
    steps: ['Kook de krieltjes 15 minuten.', 'Kook de erwten 4 minuten en pureer grof met een lepel yoghurt, citroenrasp en zout.', 'Bak de kabeljauw 3 minuten per kant in de olie.', 'Meng de rest van de yoghurt met dille en citroensap en serveer erbij.'],
  },
  {
    id: 'fp_linzendahl_ei', name: 'Rode-linzendahl met spinazie en een gebakken ei', slots: ['dinner', 'lunch'], prepMinutes: 10, totalMinutes: 30, method: 'one_pan', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['vegetarisch', 'mealprep'],
    cuisine: 'indiaas', flavors: ['kruidig', 'aards', 'romig'], mainProtein: 'eieren', carbBase: 'rode_linzen', complexity: 'quick',
    ingredients: [i('rode_linzen', 60), i('tomatenblokjes', 100), i('spinazie', 80), i('kokosmelk_light', 50), i('eieren', 2), i('ui', 50), i('gember', 5), i('knoflook', 3), i('kerrie', 2), i('komijn', 1), i('griekse_yoghurt', 50)],
    steps: ['Fruit ui, gember en knoflook 3 minuten, voeg kerrie en komijn toe.', 'Voeg linzen, tomaat, kokosmelk en 250 ml water toe en kook 18 minuten tot de linzen zacht zijn.', 'Schep de spinazie erdoor. Bak de eieren.', 'Serveer met een ei en een lepel yoghurt. De dahl (zonder ei) is prima in te vriezen.'],
  },
  {
    id: 'fp_shakshuka', name: 'Shakshuka met feta, kikkererwten en volkoren pita', slots: ['dinner', 'lunch'], prepMinutes: 10, totalMinutes: 25, method: 'one_pan', batchFriendly: false, tags: ['eieren', 'vegetarisch'],
    cuisine: 'midden_oosters', flavors: ['pittig', 'kruidig'], mainProtein: 'eieren', carbBase: 'pita', complexity: 'quick',
    ingredients: [i('eieren', 3), i('tomatenblokjes', 200), i('paprika', 100), i('ui', 50), i('kikkererwten', 60), i('feta', 20), i('pita', 1), i('harissa', 5), i('komijn', 1), i('gerookte_paprika', 1), i('verse_peterselie', 5)],
    steps: ['Fruit ui en paprika 5 minuten, voeg komijn, gerookte paprika en harissa toe.', 'Voeg tomaat en kikkererwten toe en laat 8 minuten pruttelen.', 'Maak kuiltjes, breek de eieren erin en laat afgedekt 6–8 minuten garen.', 'Verkruimel feta en peterselie erover en serveer met warme pita.'],
  },
  {
    id: 'fp_moussaka_light', name: 'Moussaka light met aubergine, mager gehakt en yoghurtlaag', slots: ['dinner'], prepMinutes: 30, totalMinutes: 75, method: 'oven', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['vlees', 'mealprep', 'avontuurlijk'],
    cuisine: 'grieks', flavors: ['kruidig', 'romig', 'hartig'], mainProtein: 'rundergehakt', carbBase: 'aardappelen', complexity: 'adventurous',
    ingredients: [i('rundergehakt', 125), i('aubergine', 200), i('tomatenblokjes', 120), i('aardappelen', 100), i('ui', 50), i('griekse_yoghurt', 80), i('eieren', 0.5), i('parmezaan', 10), i('kaneel', 1), i('oregano', 1), i('knoflook', 3), i('olijfolie', 4)],
    steps: ['Snijd aubergine en aardappel in plakken, bestrijk dun met olie en rooster 15 minuten op 210 °C.', 'Bak gehakt met ui en knoflook rul, voeg tomaat, kaneel en oregano toe en laat 10 minuten pruttelen.', 'Laag aardappel, aubergine en gehaktsaus in een ovenschaal. Klop yoghurt met ei en Parmezaan en giet erover.', 'Bak 30 minuten op 190 °C. Laat 10 minuten rusten. Extra porties vries je per portie in.'],
  },
  {
    id: 'fp_kofta_tabouleh', name: 'Kofta van rundergehakt met bulgur-tabouleh en tahinyoghurt', slots: ['dinner'], prepMinutes: 20, totalMinutes: 35, method: 'grill', batchFriendly: false, tags: ['vlees', 'kruidig'],
    cuisine: 'midden_oosters', flavors: ['kruidig', 'fris', 'kruiden'], mainProtein: 'rundergehakt', carbBase: 'bulgur', complexity: 'normal',
    ingredients: [i('rundergehakt', 140), i('bulgur', 50), i('tomaat', 100), i('komkommer', 100), i('verse_peterselie', 10), i('citroen', 0.5), i('griekse_yoghurt', 50), i('tahin', 8), i('ui', 30), i('komijn', 1), i('gemalen_koriander', 1), i('kaneel', 1)],
    steps: ['Meng gehakt met geraspte ui, komijn, koriander, kaneel en zout. Vorm langwerpige koftas.', 'Wel de bulgur en meng met fijngesneden tomaat, komkommer, peterselie en citroensap.', 'Grill of bak de koftas 8–10 minuten rondom.', 'Roer yoghurt met tahin en een snuf zout en serveer erbij.'],
  },
  {
    id: 'fp_bolognese_linzen', name: 'Spaghetti bolognese met linzen en extra groente', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'stovetop', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['vlees', 'mealprep'],
    cuisine: 'italiaans', flavors: ['hartig', 'umami'], mainProtein: 'rundergehakt', carbBase: 'spaghetti', complexity: 'normal',
    ingredients: [i('rundergehakt', 100), i('rode_linzen', 25), i('spaghetti', 70), i('tomatenblokjes', 150), i('courgette', 100), i('champignons', 75), i('ui', 50), i('tomatenpuree', 15), i('italiaanse_kruiden', 1), i('parmezaan', 10)],
    steps: ['Bak gehakt met ui rul, voeg fijngesneden courgette en champignons toe.', 'Roer tomatenpuree, kruiden, tomatenblokjes, linzen en 150 ml water erdoor en laat 25 minuten zacht koken.', 'Kook de spaghetti.', 'Serveer met Parmezaan. Vries extra saus per portie in.'],
  },
  {
    id: 'fp_smashburger', name: 'Smashburger met cheddar en ovenfriet', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: false, tags: ['vlees', 'comfort'],
    cuisine: 'amerikaans', flavors: ['hartig', 'umami'], mainProtein: 'rundergehakt', carbBase: 'hamburgerbroodje', complexity: 'quick', treat: true,
    ingredients: [i('rundergehakt', 150), i('hamburgerbroodje', 1), i('cheddar', 20), i('ovenfriet', 150), i('sla', 30), i('tomaat', 60), i('ui', 20), i('dijonmosterd', 5)],
    steps: ['Bak de friet in de airfryer of oven.', 'Verdeel het gehakt in 2 balletjes, druk ze in een gloeiendhete pan plat en bak 2 minuten per kant. Leg de cheddar erop.', 'Rooster het broodje en beleg met sla, tomaat, ui en mosterd.', 'Vrije maaltijd: geniet ervan zonder schuldgevoel.'],
  },
  {
    id: 'fp_caesar_kip', name: 'Caesarsalade met gegrilde kip, Parmezaan en krokante croutons', slots: ['dinner', 'lunch'], prepMinutes: 15, totalMinutes: 20, method: 'pan', batchFriendly: false, tags: ['kip', 'salade'],
    cuisine: 'amerikaans', flavors: ['hartig', 'romig', 'fris'], mainProtein: 'kipfilet', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('kipfilet', 140), i('sla', 100), i('parmezaan', 10), i('volkorenbrood', 1), i('griekse_yoghurt', 40), i('dijonmosterd', 3), i('citroen', 0.25), i('eieren', 1), i('knoflook', 1)],
    steps: ['Kook het ei 8 minuten. Snijd het brood in blokjes en rooster in een droge pan.', 'Bak de kip 10 minuten en snijd in plakken.', 'Roer yoghurt, mosterd, citroensap, knoflook en de helft van de Parmezaan tot dressing.', 'Meng sla met dressing, leg kip, ei, croutons en de rest van de Parmezaan erop.'],
  },
  {
    id: 'fp_halloumi_quinoa', name: 'Gegrilde halloumi met quinoa, geroosterde groenten en za’atar', slots: ['dinner', 'lunch'], prepMinutes: 15, totalMinutes: 30, method: 'oven', batchFriendly: false, tags: ['vegetarisch'],
    cuisine: 'midden_oosters', flavors: ['hartig', 'kruidig', 'citrus'], mainProtein: 'halloumi', carbBase: 'quinoa', complexity: 'quick',
    ingredients: [i('halloumi', 75), i('quinoa', 50), i('courgette', 100), i('paprika', 100), i('kikkererwten', 50), i('griekse_yoghurt', 50), i('zaatar', 2), i('citroen', 0.25), i('olijfolie', 4)],
    steps: ['Rooster courgette, paprika en kikkererwten 20 minuten op 210 °C met olie en de helft van de za’atar.', 'Kook de quinoa 12 minuten.', 'Bak de halloumi in plakken 2 minuten per kant in een droge pan.', 'Serveer met yoghurt, citroen en de rest van de za’atar.'],
  },
  {
    id: 'fp_spitskool_kerrie', name: 'Spitskoolschotel met kip, kerrie en krieltjes', slots: ['dinner'], prepMinutes: 15, totalMinutes: 40, method: 'oven', batchFriendly: true, yieldServings: 2, tags: ['kip', 'ovenschotel'],
    cuisine: 'nederlands', flavors: ['kruidig', 'mild', 'romig'], mainProtein: 'kipfilet', carbBase: 'krieltjes', complexity: 'normal',
    ingredients: [i('kipfilet', 140), i('spitskool', 200), i('krieltjes', 200), i('creme_fraiche_light', 30), i('ui', 50), i('kerrie', 2), i('kaas_30', 15)],
    steps: ['Kook de krieltjes 12 minuten voor.', 'Bak kip met ui en kerrie 5 minuten, voeg de gesneden spitskool toe en bak 3 minuten mee. Roer de crème fraîche erdoor.', 'Schep met de krieltjes in een ovenschaal, bestrooi met kaas en bak 15 minuten op 200 °C.', 'Restje? Lekker als lunch voor morgen.'],
  },
  {
    id: 'fp_prei_stamppot_steak', name: 'Preistamppot met mosterd en biefstukreepjes', slots: ['dinner'], prepMinutes: 15, totalMinutes: 30, method: 'stovetop', batchFriendly: false, tags: ['vlees', 'comfort'],
    cuisine: 'nederlands', flavors: ['hartig', 'romig'], mainProtein: 'biefstuk', carbBase: 'aardappelen', complexity: 'quick',
    ingredients: [i('aardappelen', 250), i('prei', 150), i('biefstuk', 130), i('halfvolle_melk', 50), i('dijonmosterd', 8), i('nootmuskaat', 1), i('olijfolie', 3)],
    steps: ['Kook de aardappelen 20 minuten; stoof de prei in ringen de laatste 6 minuten mee.', 'Stamp met warme melk, mosterd, nootmuskaat, peper en zout.', 'Bak de biefstukreepjes op hoog vuur 2 minuten.', 'Serveer de reepjes op de stamppot.'],
  },
  {
    id: 'fp_kip_venkel_sinaasappel', name: 'Kippendij met venkel, sinaasappel en olijven, met couscous', slots: ['dinner'], prepMinutes: 15, totalMinutes: 45, method: 'oven', batchFriendly: false, tags: ['kip', 'avontuurlijk'],
    cuisine: 'italiaans', flavors: ['citrus', 'fris', 'kruiden'], mainProtein: 'kippendij', carbBase: 'couscous', complexity: 'adventurous',
    ingredients: [i('kippendij', 150), i('venkel', 150), i('sinaasappel', 0.5), i('olijven', 15), i('couscous', 50), i('rozemarijn', 1), i('olijfolie', 5), i('knoflook', 2)],
    steps: ['Verwarm de oven op 200 °C. Snijd venkel in partjes en sinaasappel in schijfjes.', 'Leg kip, venkel, sinaasappel, olijven, knoflook en rozemarijn in een schaal, besprenkel met olie en bak 35 minuten.', 'Wel de couscous met heet water en schep er wat braadvocht door.', 'Serveer de kip met de geroosterde venkel.'],
  },
  {
    id: 'fp_peruaanse_kip', name: 'Peruaanse ovenkip met groene korianderyoghurt en geroosterde aardappel', slots: ['dinner'], prepMinutes: 15, totalMinutes: 45, method: 'oven', batchFriendly: false, tags: ['kip', 'avontuurlijk'],
    cuisine: 'peruaans', flavors: ['kruidig', 'fris', 'rokerig'], mainProtein: 'kippendij', carbBase: 'aardappelen', complexity: 'adventurous',
    ingredients: [i('kippendij', 160), i('aardappelen', 200), i('broccoli', 120), i('griekse_yoghurt', 60), i('verse_koriander', 10), i('limoen', 0.5), i('knoflook', 3), i('komijn', 1), i('gerookte_paprika', 1), i('chilivlokken', 1), i('olijfolie', 5)],
    steps: ['Marineer de kip met knoflook, komijn, gerookte paprika, limoensap en zout.', 'Rooster kip en aardappelpartjes 35 minuten op 210 °C; voeg de broccoli de laatste 10 minuten toe.', 'Pureer yoghurt met koriander, chilivlokken en een snuf zout tot een groene saus.', 'Serveer met de saus.'],
  },
  {
    id: 'fp_kip_cacciatore', name: 'Kip cacciatore met paprika, champignons en olijven', slots: ['dinner'], prepMinutes: 15, totalMinutes: 45, method: 'one_pan', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['kip', 'mealprep'],
    cuisine: 'italiaans', flavors: ['hartig', 'kruiden'], mainProtein: 'kippendij', carbBase: 'volkorenbrood', complexity: 'normal',
    ingredients: [i('kippendij', 150), i('paprika', 100), i('champignons', 80), i('tomatenblokjes', 150), i('olijven', 10), i('ui', 40), i('knoflook', 3), i('rozemarijn', 1), i('volkorenbrood', 1)],
    steps: ['Bak de kip goudbruin in een braadpan en haal eruit.', 'Bak ui, paprika en champignons 5 minuten, voeg knoflook, rozemarijn en tomaat toe.', 'Leg de kip terug, voeg de olijven toe en stoof 25 minuten zacht.', 'Serveer met geroosterd brood om de saus op te deppen. Vries extra porties in.'],
  },
  {
    id: 'fp_tortilla_espanola', name: 'Tortilla española met rucola-tomatensalade', slots: ['dinner', 'lunch'], prepMinutes: 15, totalMinutes: 35, method: 'pan', batchFriendly: true, yieldServings: 2, tags: ['eieren', 'vegetarisch'],
    cuisine: 'spaans', flavors: ['hartig', 'mild'], mainProtein: 'eieren', carbBase: 'aardappelen', complexity: 'normal',
    ingredients: [i('eieren', 3), i('aardappelen', 150), i('ui', 50), i('rucola', 30), i('tomaat', 80), i('olijfolie', 6), i('griekse_yoghurt', 50)],
    steps: ['Snijd aardappel en ui in dunne plakjes en bak 15 minuten zacht in de olie.', 'Klop de eieren met zout, meng de aardappel erdoor en bak op laag vuur 8 minuten.', 'Keer met een bord om en bak nog 4 minuten.', 'Serveer met rucola, tomaat en een lepel yoghurt. Koud is hij morgen een prima lunch.'],
  },
  {
    id: 'fp_zalm_sesam_bimi', name: 'Krokante zalm met bimi, gember en zoete-aardappelpuree', slots: ['dinner'], prepMinutes: 15, totalMinutes: 30, method: 'airfryer', batchFriendly: false, tags: ['vis'],
    cuisine: 'japans', flavors: ['umami', 'zoetzuur'], mainProtein: 'zalmfilet', carbBase: 'zoete_aardappel', complexity: 'quick',
    ingredients: [i('zalmfilet', 125), i('bimi', 125), i('zoete_aardappel', 200), i('sojasaus', 10), i('honing', 3), i('gember', 5), i('limoen', 0.25)],
    steps: ['Kook de zoete aardappel in blokjes 12 minuten en stamp met limoensap en zout.', 'Meng sojasaus, honing en geraspte gember. Bestrijk de zalm ermee.', 'Bak de zalm 10 minuten in de airfryer op 190 °C; leg de bimi de laatste 5 minuten erbij.', 'Serveer op de puree met de rest van de saus.'],
  },
  // ───────────────────────── Lunch ─────────────────────────
  {
    id: 'fp_lunch_gerookte_zalm', name: 'Volkorenbrood met gerookte zalm, ei en dille-yoghurt', slots: ['lunch'], prepMinutes: 10, totalMinutes: 12, method: 'stovetop', batchFriendly: false, tags: ['vis', 'snel'],
    cuisine: 'scandinavisch', flavors: ['fris', 'kruiden'], mainProtein: 'gerookte_zalm', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('volkorenbrood', 2), i('gerookte_zalm', 60), i('eieren', 1), i('griekse_yoghurt', 30), i('verse_dille', 2), i('komkommer', 50)],
    steps: ['Kook het ei 8 minuten en snijd in plakjes.', 'Meng yoghurt met dille en peper.', 'Besmeer het brood met de dille-yoghurt en beleg met zalm, ei en komkommer.'],
  },
  {
    id: 'fp_lunch_pita_kip', name: 'Griekse pita met kip, tzatziki en feta', slots: ['lunch'], prepMinutes: 10, totalMinutes: 12, method: 'pan', batchFriendly: false, tags: ['kip', 'snel'],
    cuisine: 'grieks', flavors: ['fris', 'kruiden'], mainProtein: 'kipfilet', carbBase: 'pita', complexity: 'quick',
    ingredients: [i('pita', 1), i('kipfilet', 100), i('tzatziki', 40), i('tomaat', 60), i('komkommer', 60), i('feta', 15), i('oregano', 1)],
    steps: ['Bak de kipreepjes met oregano 6 minuten.', 'Rooster de pita en snijd open.', 'Vul met kip, tomaat, komkommer, feta en tzatziki.'],
  },
  {
    id: 'fp_lunch_tonijn_kikkererwten', name: 'Kikkererwten-tonijnsalade met citroen, peterselie en rucola', slots: ['lunch'], prepMinutes: 8, totalMinutes: 8, method: 'no_cook', batchFriendly: false, tags: ['vis', 'snel'],
    cuisine: 'italiaans', flavors: ['fris', 'citrus', 'kruiden'], mainProtein: 'tonijn', carbBase: 'kikkererwten', complexity: 'quick',
    ingredients: [i('tonijn', 100), i('kikkererwten', 80), i('rucola', 30), i('tomaat', 80), i('ui', 15), i('verse_peterselie', 5), i('citroen', 0.25), i('olijfolie', 5), i('volkorenbrood', 1)],
    steps: ['Spoel de kikkererwten af en laat de tonijn uitlekken.', 'Meng met tomaat, fijne ui, peterselie, citroensap en olie.', 'Serveer op rucola met een snee brood.'],
  },
  {
    id: 'fp_lunch_burrito_bowl', name: 'Lunchbowl met kip, zwarte bonen, maïs en avocado', slots: ['lunch'], prepMinutes: 12, totalMinutes: 15, method: 'pan', batchFriendly: false, tags: ['kip'],
    cuisine: 'mexicaans', flavors: ['fris', 'pittig', 'citrus'], mainProtein: 'kipfilet', carbBase: 'zwarte_bonen', complexity: 'quick',
    ingredients: [i('kipfilet', 100), i('zwarte_bonen', 80), i('mais', 40), i('tomaat', 60), i('avocado', 0.25), i('griekse_yoghurt', 30), i('limoen', 0.25), i('sla', 40), i('chilipoeder', 1), i('volkoren_wraps', 1)],
    steps: ['Bak de kip met chilipoeder 6 minuten.', 'Verwarm bonen en maïs kort mee.', 'Bouw een bowl met sla, kip, bonen, maïs, tomaat en avocado; top met limoenyoghurt. Scheur de wrap erbij.'],
  },
  {
    id: 'fp_lunch_caprese_wrap', name: 'Caprese-wrap met mozzarella, tomaat, pesto en kip', slots: ['lunch'], prepMinutes: 8, totalMinutes: 8, method: 'no_cook', batchFriendly: false, tags: ['kip', 'snel'],
    cuisine: 'italiaans', flavors: ['kruiden', 'fris'], mainProtein: 'mozzarella_light', carbBase: 'volkoren_wraps', complexity: 'quick',
    ingredients: [i('volkoren_wraps', 1), i('mozzarella_light', 50), i('tomaat', 80), i('pesto', 8), i('kipfilet', 70), i('rucola', 20)],
    steps: ['Bak of gebruik een restje kip.', 'Besmeer de wrap met pesto.', 'Beleg met mozzarella, tomaat, kip en rucola en rol op.'],
  },
  {
    id: 'fp_lunch_linzensoep', name: 'Linzensoep met harissa, yoghurt en brood', slots: ['lunch'], prepMinutes: 10, totalMinutes: 30, method: 'stovetop', batchFriendly: true, yieldServings: 3, freezable: true, tags: ['vegetarisch', 'mealprep'],
    cuisine: 'noord_afrikaans', flavors: ['kruidig', 'aards', 'pittig'], mainProtein: 'rode_linzen', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('rode_linzen', 50), i('tomatenblokjes', 100), i('ui', 40), i('harissa', 5), i('bouillon', 3), i('komijn', 1), i('griekse_yoghurt', 60), i('volkorenbrood', 1), i('citroen', 0.25)],
    steps: ['Fruit de ui, voeg komijn en harissa toe.', 'Voeg linzen, tomaat en 350 ml bouillon toe en kook 20 minuten.', 'Pureer grof, breng op smaak met citroen.', 'Serveer met yoghurt en brood. Vries extra porties in.'],
  },
  {
    id: 'fp_lunch_eiersalade', name: 'Eiersalade met kerrie-yoghurt op volkorenbrood', slots: ['lunch'], prepMinutes: 10, totalMinutes: 12, method: 'stovetop', batchFriendly: false, tags: ['eieren', 'snel'],
    cuisine: 'nederlands', flavors: ['mild', 'kruidig'], mainProtein: 'eieren', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('eieren', 2), i('griekse_yoghurt', 40), i('kerrie', 1), i('volkorenbrood', 2), i('komkommer', 60), i('sla', 20)],
    steps: ['Kook de eieren 9 minuten, laat schrikken en hak grof.', 'Meng met yoghurt, kerrie, peper en zout.', 'Beleg het brood met sla, eiersalade en komkommer.'],
  },
  {
    id: 'fp_lunch_quinoa_kip', name: 'Quinoasalade met kip, feta, sinaasappel en komkommer', slots: ['lunch'], prepMinutes: 15, totalMinutes: 18, method: 'stovetop', batchFriendly: true, yieldServings: 2, tags: ['kip', 'mealprep'],
    cuisine: 'mediterraan', flavors: ['fris', 'citrus'], mainProtein: 'kipfilet', carbBase: 'quinoa', complexity: 'quick',
    ingredients: [i('quinoa', 50), i('kipfilet', 90), i('feta', 20), i('komkommer', 80), i('sinaasappel', 0.5), i('rucola', 20), i('verse_peterselie', 5), i('olijfolie', 4)],
    steps: ['Kook de quinoa 12 minuten en laat afkoelen.', 'Bak de kip en snijd in stukjes.', 'Meng met komkommer, sinaasappelpartjes, rucola, peterselie, feta en olie.'],
  },
  {
    id: 'fp_lunch_pasta_pesto', name: 'Pastasalade met kip, pesto, tomaat en mozzarella', slots: ['lunch'], prepMinutes: 15, totalMinutes: 18, method: 'stovetop', batchFriendly: true, yieldServings: 2, tags: ['kip', 'mealprep'],
    cuisine: 'italiaans', flavors: ['kruiden', 'hartig'], mainProtein: 'kipfilet', carbBase: 'volkoren_pasta', complexity: 'quick',
    ingredients: [i('volkoren_pasta', 60), i('kipfilet', 100), i('pesto', 10), i('tomaat', 80), i('rucola', 20), i('mozzarella_light', 20)],
    steps: ['Kook de pasta en spoel koud.', 'Bak de kip en snijd in stukjes.', 'Meng alles met de pesto. Blijft 2 dagen goed in de koelkast.'],
  },
  // ───────────────────────── Ontbijt ─────────────────────────
  {
    id: 'fp_ontbijt_griekse_yoghurt', name: 'Griekse yoghurt met granola, frambozen en honing', slots: ['breakfast'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, tags: ['snel', 'eiwitrijk'],
    cuisine: 'grieks', flavors: ['fris'], mainProtein: 'griekse_yoghurt', carbBase: 'granola', complexity: 'quick',
    ingredients: [i('griekse_yoghurt', 250), i('granola', 30), i('frambozen', 80), i('honing', 5)],
    steps: ['Schep de yoghurt in een kom.', 'Top met (ontdooide) frambozen, granola en een beetje honing.'],
  },
  {
    id: 'fp_ontbijt_omelet_feta', name: 'Spinazie-feta-omelet met volkorenbrood', slots: ['breakfast'], prepMinutes: 8, totalMinutes: 10, method: 'pan', batchFriendly: false, tags: ['eieren', 'warm'],
    cuisine: 'grieks', flavors: ['hartig'], mainProtein: 'eieren', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('eieren', 3), i('spinazie', 60), i('feta', 20), i('volkorenbrood', 1), i('tomaat', 50)],
    steps: ['Laat de spinazie slinken in een pan.', 'Giet de losgeklopte eieren erover, verkruimel de feta erop en bak tot gestold.', 'Serveer met brood en tomaat.'],
  },
  {
    id: 'fp_ontbijt_chia_mango', name: 'Overnight oats met chiazaad, mango en skyr', slots: ['breakfast'], prepMinutes: 4, totalMinutes: 4, method: 'no_cook', batchFriendly: true, yieldServings: 2, tags: ['voorbereiden'],
    cuisine: 'internationaal', flavors: ['fris'], mainProtein: 'skyr', carbBase: 'havermout', complexity: 'quick',
    ingredients: [i('havermout', 40), i('chiazaad', 10), i('skyr', 150), i('halfvolle_melk', 100), i('mango', 80)],
    steps: ['Meng havermout, chiazaad, skyr en melk in een pot.', 'Zet een nacht in de koelkast.', 'Top met mango. Maak er meteen twee: blijft 2 dagen goed.'],
  },
  {
    id: 'fp_ontbijt_avocado_ei', name: 'Avocadotoast met gepocheerd ei en chilivlokken', slots: ['breakfast'], prepMinutes: 10, totalMinutes: 10, method: 'stovetop', batchFriendly: false, tags: ['eieren', 'warm'],
    cuisine: 'amerikaans', flavors: ['romig', 'pittig'], mainProtein: 'eieren', carbBase: 'volkorenbrood', complexity: 'quick',
    ingredients: [i('volkorenbrood', 2), i('avocado', 0.5), i('eieren', 2), i('chilivlokken', 1), i('citroen', 0.25)],
    steps: ['Pocheer de eieren 3 minuten in zacht kokend water met een scheut azijn.', 'Prak de avocado met citroensap en zout en smeer op het geroosterde brood.', 'Leg de eieren erop en bestrooi met chilivlokken.'],
  },
  {
    id: 'fp_ontbijt_kwark_peer', name: 'Kwark met peer, kaneel en walnoten', slots: ['breakfast', 'snack'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, tags: ['snel', 'eiwitrijk'],
    cuisine: 'nederlands', flavors: ['mild'], mainProtein: 'magere_kwark', carbBase: null, complexity: 'quick',
    ingredients: [i('magere_kwark', 250), i('peer', 1), i('walnoten', 10), i('kaneel', 1)],
    steps: ['Snijd de peer in blokjes.', 'Schep over de kwark en bestrooi met walnoten en kaneel.'],
  },
  {
    id: 'fp_ontbijt_huevos', name: 'Huevos rancheros light met zwarte bonen en salsa', slots: ['breakfast', 'lunch'], prepMinutes: 10, totalMinutes: 12, method: 'pan', batchFriendly: false, tags: ['eieren', 'warm'],
    cuisine: 'mexicaans', flavors: ['pittig', 'fris'], mainProtein: 'eieren', carbBase: 'volkoren_wraps', complexity: 'quick',
    ingredients: [i('eieren', 2), i('volkoren_wraps', 1), i('zwarte_bonen', 50), i('tomaat', 80), i('chilipoeder', 1), i('verse_koriander', 3)],
    steps: ['Warm de bonen met chilipoeder en een beetje water.', 'Bak de eieren.', 'Leg bonen, ei en gesneden tomaat op de warme wrap en bestrooi met koriander.'],
  },
  {
    id: 'fp_ontbijt_pannenkoekjes', name: 'Eiwitpannenkoekjes met banaan en blauwe bessen', slots: ['breakfast'], prepMinutes: 12, totalMinutes: 15, method: 'pan', batchFriendly: false, tags: ['warm', 'eiwitrijk'],
    cuisine: 'amerikaans', flavors: ['mild'], mainProtein: 'eieren', carbBase: 'havermout', complexity: 'quick',
    ingredients: [i('havermout', 40), i('eieren', 2), i('banaan', 1), i('magere_kwark', 100), i('blauwe_bessen', 50)],
    steps: ['Pureer havermout, eieren, halve banaan en kwark tot beslag.', 'Bak kleine pannenkoekjes 2 minuten per kant.', 'Serveer met de rest van de banaan en de bessen.'],
  },
  {
    id: 'fp_ontbijt_skyr_kiwi', name: 'Skyr met kiwi, pindakaas en havermout', slots: ['breakfast'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, tags: ['snel', 'eiwitrijk'],
    cuisine: 'scandinavisch', flavors: ['fris'], mainProtein: 'skyr', carbBase: 'havermout', complexity: 'quick',
    ingredients: [i('skyr', 200), i('kiwi', 1), i('pindakaas', 10), i('havermout', 25)],
    steps: ['Schep de skyr in een kom.', 'Top met kiwi in plakjes, havermout en een lepel pindakaas.'],
  },
  // ───────────────────────── Tussendoor ─────────────────────────
  {
    id: 'fp_snack_yoghurt_honing', name: 'Griekse yoghurt met honing en kaneel', slots: ['snack'], prepMinutes: 1, totalMinutes: 1, method: 'no_cook', batchFriendly: false, tags: ['eiwitrijk'],
    cuisine: 'grieks', flavors: ['mild'], mainProtein: 'griekse_yoghurt', carbBase: null, complexity: 'quick',
    ingredients: [i('griekse_yoghurt', 170), i('honing', 5), i('kaneel', 1)],
    steps: ['Roer honing en kaneel door de yoghurt.'],
  },
  {
    id: 'fp_snack_chocolade_walnoot', name: 'Twee blokjes pure chocolade met walnoten', slots: ['snack'], prepMinutes: 0, totalMinutes: 0, method: 'no_cook', batchFriendly: false, tags: ['genieten'],
    cuisine: 'internationaal', flavors: ['aards'], mainProtein: 'walnoten', carbBase: null, complexity: 'quick',
    ingredients: [i('pure_chocolade', 15), i('walnoten', 10)],
    steps: ['Even genieten.'],
  },
  {
    id: 'fp_snack_kiwi_skyr', name: 'Skyr met kiwi', slots: ['snack'], prepMinutes: 2, totalMinutes: 2, method: 'no_cook', batchFriendly: false, tags: ['eiwitrijk'],
    cuisine: 'scandinavisch', flavors: ['fris'], mainProtein: 'skyr', carbBase: null, complexity: 'quick',
    ingredients: [i('skyr', 150), i('kiwi', 1)],
    steps: ['Snijd de kiwi en meng door de skyr.'],
  },
  {
    id: 'fp_snack_mozzarella_tomaat', name: 'Mozzarella met tomaat en basilicum', slots: ['snack'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, tags: ['eiwitrijk'],
    cuisine: 'italiaans', flavors: ['fris', 'kruiden'], mainProtein: 'mozzarella_light', carbBase: null, complexity: 'quick',
    ingredients: [i('mozzarella_light', 60), i('tomaat', 100), i('basilicum', 1), i('balsamico', 2)],
    steps: ['Snijd mozzarella en tomaat in plakjes, bestrooi met basilicum en een druppel balsamico.'],
  },
];

export const plannerRecipes: Recipe[] = defs.map((recipe) => ({ ...recipe, source: 'builtin' as const, sourceName: 'Project 75 basisrecept' }));
