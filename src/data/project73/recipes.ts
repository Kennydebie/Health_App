import type { Recipe } from '../../types/project73';
import { ingredientMap } from './ingredients';
import { discoveryRecipes } from './discoveryRecipes';

/**
 * Built-in recipes. Amounts are per serving in the ingredient's unit (raw/dry weight).
 * Nutrition is never stored here: it is always calculated from the ingredient data.
 */
const recipeData: Recipe[] = [
  // Ontbijt
  {
    id: 'kwark_havermout_aardbei', name: 'Kwarkbowl met havermout, aardbeien en whey', slots: ['breakfast'], prepMinutes: 4, totalMinutes: 4, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk', 'snel'],
    ingredients: [{ ingredientId: 'magere_kwark', amount: 250 }, { ingredientId: 'havermout', amount: 40 }, { ingredientId: 'aardbeien', amount: 100 }, { ingredientId: 'whey', amount: 15 }],
    steps: ['Roer de whey door de kwark.', 'Schep de havermout erdoor.', 'Snijd de aardbeien en leg ze erop.'],
  },
  {
    id: 'roerei_volkorenbrood', name: 'Roerei met volkorenbrood en tomaat', slots: ['breakfast', 'lunch'], prepMinutes: 8, totalMinutes: 8, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['warm', 'eieren'],
    ingredients: [{ ingredientId: 'eieren', amount: 3 }, { ingredientId: 'volkorenbrood', amount: 2 }, { ingredientId: 'tomaat', amount: 100 }, { ingredientId: 'olijfolie', amount: 2 }],
    steps: ['Klop de eieren los met peper en zout.', 'Bak ze 3–4 minuten roerend in een pan met een paar druppels olie.', 'Serveer op het brood met plakjes tomaat.'],
  },
  {
    id: 'overnight_oats_skyr', name: 'Overnight oats met skyr en blauwe bessen', slots: ['breakfast'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: true, source: 'builtin', tags: ['voorbereiden', 'eiwitrijk'],
    ingredients: [{ ingredientId: 'havermout', amount: 50 }, { ingredientId: 'skyr', amount: 200 }, { ingredientId: 'halfvolle_melk', amount: 100 }, { ingredientId: 'blauwe_bessen', amount: 75 }],
    steps: ['Meng havermout, skyr en melk in een bakje.', 'Zet het afgedekt een nacht in de koelkast.', 'Leg de bessen er ’s ochtends op.'],
  },
  {
    id: 'skyr_banaan_havermout', name: 'Skyr met banaan en havermout', slots: ['breakfast'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['snel', 'eiwitrijk'],
    ingredients: [{ ingredientId: 'skyr', amount: 250 }, { ingredientId: 'banaan', amount: 1 }, { ingredientId: 'havermout', amount: 30 }],
    steps: ['Schep de skyr in een kom.', 'Snijd de banaan in plakjes.', 'Strooi de havermout erover.'],
  },
  {
    id: 'omelet_wrap_spinazie', name: 'Omeletwrap met spinazie en kaas', slots: ['breakfast', 'lunch'], prepMinutes: 8, totalMinutes: 8, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['warm', 'eieren'],
    ingredients: [{ ingredientId: 'eieren', amount: 2 }, { ingredientId: 'volkoren_wraps', amount: 1 }, { ingredientId: 'spinazie', amount: 50 }, { ingredientId: 'kaas_30', amount: 20 }],
    steps: ['Klop de eieren los en bak er een dunne omelet van.', 'Leg de wrap op de omelet zodat hij vastplakt en draai om.', 'Beleg met spinazie en kaas, rol op en snijd doormidden.'],
  },
  {
    id: 'kwark_appel_kaneel', name: 'Kwark met appel en havermout', slots: ['breakfast', 'snack'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['snel'],
    ingredients: [{ ingredientId: 'magere_kwark', amount: 250 }, { ingredientId: 'appel', amount: 1 }, { ingredientId: 'havermout', amount: 25 }],
    steps: ['Rasp of snijd de appel.', 'Meng met de kwark en havermout. Eventueel kaneel erover.'],
  },

  // Lunch
  {
    id: 'kipwraps_tzatziki', name: 'Volkoren kipwraps met groente en tzatziki', slots: ['lunch'], prepMinutes: 12, totalMinutes: 15, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk'],
    ingredients: [{ ingredientId: 'volkoren_wraps', amount: 2 }, { ingredientId: 'kipfilet', amount: 125 }, { ingredientId: 'komkommer', amount: 75 }, { ingredientId: 'tomaat', amount: 75 }, { ingredientId: 'sla', amount: 25 }, { ingredientId: 'tzatziki', amount: 40 }, { ingredientId: 'kruiden', amount: 2 }],
    steps: ['Snijd de kip in reepjes, bestrooi met kruiden en bak 6–7 minuten gaar.', 'Snijd komkommer en tomaat.', 'Besmeer de wraps met tzatziki, vul met sla, groente en kip en rol op.'],
  },
  {
    id: 'tonijn_ei_salade', name: 'Eiwitrijke salade met tonijn en ei', slots: ['lunch'], prepMinutes: 10, totalMinutes: 12, method: 'stovetop', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk', 'licht'],
    ingredients: [{ ingredientId: 'tonijn', amount: 110 }, { ingredientId: 'eieren', amount: 2 }, { ingredientId: 'sla', amount: 75 }, { ingredientId: 'komkommer', amount: 100 }, { ingredientId: 'tomaat', amount: 100 }, { ingredientId: 'mais', amount: 50 }, { ingredientId: 'olijfolie', amount: 5 }],
    steps: ['Kook de eieren 8 minuten en laat ze schrikken in koud water.', 'Snijd komkommer en tomaat en meng met sla en maïs.', 'Verdeel de tonijn en gehalveerde eieren erover en besprenkel met olie.'],
  },
  {
    id: 'brood_hummus_kip', name: 'Volkorenbrood met hummus, kip en komkommer', slots: ['lunch'], prepMinutes: 12, totalMinutes: 12, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['snel'],
    ingredients: [{ ingredientId: 'volkorenbrood', amount: 3 }, { ingredientId: 'hummus', amount: 40 }, { ingredientId: 'kipfilet', amount: 100 }, { ingredientId: 'komkommer', amount: 100 }],
    steps: ['Gebruik gegaarde kip van een eerder diner, of bak 100 g kipfilet 6–7 minuten.', 'Besmeer het brood met hummus.', 'Beleg met kip en plakjes komkommer.'],
  },
  {
    id: 'kip_rijst_bowl', name: 'Kip-rijstbowl met bimi en sojasaus', slots: ['lunch', 'dinner'], prepMinutes: 10, totalMinutes: 20, method: 'airfryer', batchFriendly: true, source: 'builtin', tags: ['meal-prep', 'eiwitrijk'],
    ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'rijst', amount: 70 }, { ingredientId: 'bimi', amount: 150 }, { ingredientId: 'sojasaus', amount: 10 }],
    steps: ['Kook de rijst volgens de verpakking.', 'Gaar de kip met wat kruiden 12–14 minuten in de airfryer op 200 °C.', 'Roerbak of stoom de bimi 4 minuten en serveer alles met sojasaus.'],
  },
  {
    id: 'cottage_wrap_kip', name: 'Wrap met cottage cheese, kip en paprika', slots: ['lunch'], prepMinutes: 12, totalMinutes: 12, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['snel', 'eiwitrijk'],
    ingredients: [{ ingredientId: 'volkoren_wraps', amount: 2 }, { ingredientId: 'cottage_cheese', amount: 100 }, { ingredientId: 'kipfilet', amount: 100 }, { ingredientId: 'paprika', amount: 80 }, { ingredientId: 'sla', amount: 25 }],
    steps: ['Gebruik gegaarde kip van een eerder diner, of bak 100 g kipfilet 6–7 minuten.', 'Smeer cottage cheese op de wraps.', 'Vul met kip, paprikareepjes en sla en rol op.'],
  },

  // Diner
  {
    id: 'zalm_krieltjes_broccoli', name: 'Zalm uit de oven met krieltjes en broccoli', slots: ['dinner'], prepMinutes: 8, totalMinutes: 30, method: 'oven', batchFriendly: false, source: 'builtin', tags: ['oven', 'één bakplaat'],
    ingredients: [{ ingredientId: 'zalmfilet', amount: 125 }, { ingredientId: 'krieltjes', amount: 250 }, { ingredientId: 'broccoli', amount: 200 }, { ingredientId: 'olijfolie', amount: 5 }, { ingredientId: 'kruiden', amount: 2 }],
    steps: ['Verwarm de oven voor op 200 °C.', 'Halveer de krieltjes, meng met olie en kruiden en bak 15 minuten.', 'Leg zalm en broccoliroosjes erbij en bak nog 12–15 minuten.'],
  },
  {
    id: 'gehakt_rijst_wokgroente', name: 'Mager gehakt met rijst en wokgroenten', slots: ['dinner'], prepMinutes: 12, totalMinutes: 18, method: 'pan', batchFriendly: true, source: 'builtin', tags: ['pan', 'meal-prep'],
    ingredients: [{ ingredientId: 'rundergehakt', amount: 125 }, { ingredientId: 'rijst', amount: 70 }, { ingredientId: 'wokgroente', amount: 200 }, { ingredientId: 'sojasaus', amount: 10 }, { ingredientId: 'knoflook', amount: 3 }],
    steps: ['Kook de rijst volgens de verpakking.', 'Bak het gehakt rul met de knoflook.', 'Voeg de wokgroenten toe, roerbak 5 minuten en blus af met sojasaus.'],
  },
  {
    id: 'pasta_kip_tomaat', name: 'Volkoren pasta met kip en tomatensaus', slots: ['dinner'], prepMinutes: 12, totalMinutes: 18, method: 'pan', batchFriendly: true, source: 'builtin', tags: ['pan', 'meal-prep'],
    ingredients: [{ ingredientId: 'volkoren_pasta', amount: 80 }, { ingredientId: 'kipfilet', amount: 125 }, { ingredientId: 'passata', amount: 150 }, { ingredientId: 'ui', amount: 50 }, { ingredientId: 'paprika', amount: 100 }, { ingredientId: 'olijfolie', amount: 5 }, { ingredientId: 'kruiden', amount: 2 }],
    steps: ['Kook de pasta volgens de verpakking.', 'Bak ui, paprika en kipblokjes 7 minuten in de olie.', 'Voeg passata en kruiden toe, laat 5 minuten pruttelen en meng met de pasta.'],
  },
  {
    id: 'airfryer_kip_bimi', name: 'Airfryer-kip met rijst en bimi', slots: ['dinner'], prepMinutes: 6, totalMinutes: 20, method: 'airfryer', batchFriendly: true, source: 'builtin', tags: ['airfryer', 'eiwitrijk'],
    ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'rijst', amount: 75 }, { ingredientId: 'bimi', amount: 150 }, { ingredientId: 'olijfolie', amount: 3 }, { ingredientId: 'kruiden', amount: 2 }],
    steps: ['Kook de rijst volgens de verpakking.', 'Bestrijk de kip met olie en kruiden en gaar 14 minuten in de airfryer op 200 °C.', 'Leg de bimi de laatste 5 minuten erbij.'],
  },
  {
    id: 'kip_traybake', name: 'Kip-traybake met aardappel en paprika', slots: ['dinner'], prepMinutes: 10, totalMinutes: 35, method: 'oven', batchFriendly: true, source: 'builtin', tags: ['oven', 'één bakplaat'],
    ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'krieltjes', amount: 250 }, { ingredientId: 'paprika', amount: 150 }, { ingredientId: 'ui', amount: 75 }, { ingredientId: 'olijfolie', amount: 7 }, { ingredientId: 'kruiden', amount: 3 }],
    steps: ['Verwarm de oven voor op 200 °C.', 'Snijd aardappel, paprika, ui en kip in stukken en meng met olie en kruiden.', 'Rooster alles 25–30 minuten op één bakplaat.'],
  },
  {
    id: 'chili_light', name: 'Chili con carne light met rijst', slots: ['dinner'], prepMinutes: 15, totalMinutes: 25, method: 'pan', batchFriendly: true, source: 'builtin', tags: ['meal-prep', 'vezelrijk'],
    ingredients: [{ ingredientId: 'rundergehakt', amount: 125 }, { ingredientId: 'kidneybonen', amount: 100 }, { ingredientId: 'passata', amount: 150 }, { ingredientId: 'paprika', amount: 100 }, { ingredientId: 'ui', amount: 50 }, { ingredientId: 'rijst', amount: 60 }, { ingredientId: 'kruiden', amount: 3 }],
    steps: ['Kook de rijst volgens de verpakking.', 'Bak ui en gehakt rul, voeg paprika en kruiden toe.', 'Voeg passata en uitgelekte bonen toe en laat 10 minuten zachtjes koken.'],
  },
  {
    id: 'zalm_rijst_sperzie', name: 'Zalm met rijst en sperziebonen', slots: ['dinner'], prepMinutes: 8, totalMinutes: 20, method: 'airfryer', batchFriendly: false, source: 'builtin', tags: ['airfryer'],
    ingredients: [{ ingredientId: 'zalmfilet', amount: 125 }, { ingredientId: 'rijst', amount: 70 }, { ingredientId: 'sperziebonen', amount: 200 }, { ingredientId: 'sojasaus', amount: 5 }],
    steps: ['Kook de rijst en de sperziebonen (6–8 minuten).', 'Gaar de zalm 10–12 minuten in de airfryer op 180 °C.', 'Serveer met een scheutje sojasaus.'],
  },
  {
    id: 'ovenfrittata', name: 'Ovenfrittata met groente en kaas', slots: ['dinner', 'lunch'], prepMinutes: 10, totalMinutes: 30, method: 'oven', batchFriendly: true, source: 'builtin', tags: ['vegetarisch', 'oven'],
    ingredients: [{ ingredientId: 'eieren', amount: 4 }, { ingredientId: 'paprika', amount: 100 }, { ingredientId: 'spinazie', amount: 75 }, { ingredientId: 'kaas_30', amount: 25 }, { ingredientId: 'volkorenbrood', amount: 2 }],
    steps: ['Verwarm de oven voor op 190 °C.', 'Klop de eieren los en meng met paprika, spinazie en kaas.', 'Bak 20 minuten in een ovenschaal. Eet met het brood.'],
  },
  {
    id: 'burrito_bowl', name: 'Burritowraps met gehakt, bonen en maïs', slots: ['dinner'], prepMinutes: 15, totalMinutes: 18, method: 'pan', batchFriendly: false, source: 'builtin', tags: ['pan'],
    ingredients: [{ ingredientId: 'volkoren_wraps', amount: 2 }, { ingredientId: 'rundergehakt', amount: 100 }, { ingredientId: 'kidneybonen', amount: 60 }, { ingredientId: 'mais', amount: 40 }, { ingredientId: 'paprika', amount: 75 }, { ingredientId: 'tzatziki', amount: 30 }, { ingredientId: 'kruiden', amount: 3 }],
    steps: ['Bak het gehakt rul met kruiden.', 'Voeg paprika, bonen en maïs toe en warm 4 minuten mee.', 'Vul de wraps en serveer met tzatziki.'],
  },
  {
    id: 'zoete_aardappel_kip', name: 'Zoete aardappel met kip en broccoli uit de oven', slots: ['dinner'], prepMinutes: 8, totalMinutes: 30, method: 'oven', batchFriendly: true, source: 'builtin', tags: ['oven', 'één bakplaat'],
    ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'zoete_aardappel', amount: 200 }, { ingredientId: 'broccoli', amount: 200 }, { ingredientId: 'olijfolie', amount: 5 }, { ingredientId: 'kruiden', amount: 2 }],
    steps: ['Verwarm de oven voor op 200 °C.', 'Snijd zoete aardappel in blokjes en bak 10 minuten met olie en kruiden.', 'Voeg kip en broccoli toe en bak nog 15–18 minuten.'],
  },

  // Tussendoor
  {
    id: 'skyr_bessen', name: 'Skyr met blauwe bessen', slots: ['snack'], prepMinutes: 1, totalMinutes: 1, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk'],
    ingredients: [{ ingredientId: 'skyr', amount: 200 }, { ingredientId: 'blauwe_bessen', amount: 50 }],
    steps: ['Schep de skyr in een kom en leg de bessen erop.'],
  },
  {
    id: 'appel_snack', name: 'Appel', slots: ['snack'], prepMinutes: 0, totalMinutes: 0, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['fruit'],
    ingredients: [{ ingredientId: 'appel', amount: 1 }],
    steps: ['Was de appel en eet hem zo op.'],
  },
  {
    id: 'banaan_snack', name: 'Banaan', slots: ['snack'], prepMinutes: 0, totalMinutes: 0, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['fruit'],
    ingredients: [{ ingredientId: 'banaan', amount: 1 }],
    steps: ['Pellen en eten.'],
  },
  {
    id: 'cottage_komkommer', name: 'Cottage cheese met komkommer', slots: ['snack'], prepMinutes: 2, totalMinutes: 2, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk'],
    ingredients: [{ ingredientId: 'cottage_cheese', amount: 150 }, { ingredientId: 'komkommer', amount: 100 }],
    steps: ['Snijd de komkommer in stukjes en eet met de cottage cheese.'],
  },
  {
    id: 'eiwitshake', name: 'Eiwitshake met melk', slots: ['snack'], prepMinutes: 1, totalMinutes: 1, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk', 'snel'],
    ingredients: [{ ingredientId: 'whey', amount: 30 }, { ingredientId: 'halfvolle_melk', amount: 250 }],
    steps: ['Schud de whey met de melk in een shaker.'],
  },
  {
    id: 'hummus_groente', name: 'Hummus met komkommer en paprika', slots: ['snack'], prepMinutes: 3, totalMinutes: 3, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['groente'],
    ingredients: [{ ingredientId: 'hummus', amount: 40 }, { ingredientId: 'komkommer', amount: 100 }, { ingredientId: 'paprika', amount: 80 }],
    steps: ['Snijd komkommer en paprika in staafjes en dip in de hummus.'],
  },
  {
    id: 'kwark_aardbei_snack', name: 'Magere kwark met aardbeien', slots: ['snack'], prepMinutes: 2, totalMinutes: 2, method: 'no_cook', batchFriendly: false, source: 'builtin', tags: ['eiwitrijk'],
    ingredients: [{ ingredientId: 'magere_kwark', amount: 200 }, { ingredientId: 'aardbeien', amount: 100 }],
    steps: ['Snijd de aardbeien en meng met de kwark.'],
  },
  {
    id: 'gekookte_eieren', name: 'Twee gekookte eieren', slots: ['snack'], prepMinutes: 2, totalMinutes: 10, method: 'stovetop', batchFriendly: true, source: 'builtin', tags: ['eiwitrijk'],
    ingredients: [{ ingredientId: 'eieren', amount: 2 }],
    steps: ['Kook de eieren 8 minuten. Kook er gerust meer tegelijk; ze blijven 3 dagen goed in de koelkast.'],
  },
];

/** Extra inexpensive, plant-forward dishes. These are different preparations, not renamed duplicates. */
function dish(id: string, name: string, slots: Recipe['slots'], method: Recipe['method'], prepMinutes: number, amounts: Array<[string, number]>, steps: string[], tags: string[] = []): Recipe {
  return { id, name, slots, method, prepMinutes, totalMinutes: method === 'no_cook' ? prepMinutes : prepMinutes + 10, ingredients: amounts.map(([ingredientId, amount]) => ({ ingredientId, amount })), steps, tags, batchFriendly: method !== 'no_cook', source: 'builtin' };
}

recipeData.push(
  // Verschillende ontbijtbereidingen: brood, pannenkoek, warme pap, toast, pudding, hartig.
  dish('cottage_tomaat_toast', 'Volkoren toast met cottage cheese en tomaat', ['breakfast'], 'no_cook', 5, [['volkorenbrood', 3], ['cottage_cheese', 200], ['tomaat', 100]], ['Rooster het brood naar wens.', 'Verdeel cottage cheese en tomaat over het brood en voeg peper toe.']),
  dish('haverpannenkoek_banaan', 'Haverpannenkoekjes met banaan en kwark', ['breakfast'], 'pan', 12, [['havermout', 40], ['eieren', 1], ['magere_kwark', 200], ['banaan', 1], ['olijfolie', 2]], ['Prak de helft van de banaan en meng met het ei, havermout en 50 g kwark.', 'Bak kleine pannenkoekjes 3 minuten per kant in de olie.', 'Serveer met de rest van de kwark en banaan.']),
  dish('warme_haver_peer', 'Warme havermout met peer, noten en skyr', ['breakfast'], 'stovetop', 6, [['havermout', 45], ['halfvolle_melk', 150], ['skyr', 200], ['peer', 1], ['ongezouten_noten', 15]], ['Verwarm havermout, melk en blokjes peer al roerend 5 minuten.', 'Haal de pan van het vuur. Serveer met koude skyr en noten.']),
  dish('wentelteefjes_kwark', 'Volkoren wentelteefjes met warme aardbeien en kwark', ['breakfast'], 'pan', 10, [['volkorenbrood', 3], ['eieren', 1], ['halfvolle_melk', 75], ['magere_kwark', 150], ['aardbeien', 150], ['olijfolie', 2]], ['Klop ei en melk los en haal het brood erdoor.', 'Bak het brood aan beide zijden gaar.', 'Verwarm de aardbeien kort in dezelfde pan en serveer met de kwark.']),
  dish('tofu_roerontbijt', 'Tofuroerei met spinazie op volkorenbrood', ['breakfast'], 'pan', 10, [['tofu', 200], ['volkorenbrood', 3], ['spinazie', 100], ['tomaat', 100], ['olijfolie', 3], ['kruiden', 2]], ['Verkruimel de tofu en bak 5 minuten in olie en kruiden.', 'Voeg spinazie en tomaat toe en verwarm tot de spinazie is geslonken.', 'Serveer met geroosterd volkorenbrood.']),
  dish('hartige_haver_kaas', 'Hartige havermout met cottage cheese en spinazie', ['breakfast'], 'stovetop', 8, [['havermout', 45], ['halfvolle_melk', 150], ['cottage_cheese', 175], ['spinazie', 100], ['tomaat', 100], ['kaas_30', 15]], ['Kook de havermout 5 minuten zachtjes in de melk met een scheut water.', 'Roer spinazie en cottage cheese erdoor en warm goed door.', 'Serveer met tomaat, kaas en peper.']),
  dish('ontbijt_melkshake_toast', 'Pindakaastoast met kwark en hele aardbeien', ['breakfast'], 'no_cook', 5, [['magere_kwark', 250], ['halfvolle_melk', 150], ['aardbeien', 200], ['volkorenbrood', 2], ['pindakaas', 15]], ['Schep de kwark in een kom en eet de aardbeien in stukjes, niet gepureerd.', 'Rooster het brood en besmeer met pindakaas.', 'Eet het brood erbij en drink de melk apart.']),
  dish('appel_haver_oven', 'Warme appel-haver crumble met skyr', ['breakfast'], 'oven', 8, [['appel', 1], ['havermout', 40], ['ongezouten_noten', 15], ['skyr', 250], ['halfvolle_melk', 75]], ['Snijd de appel klein en leg in een ovenschaaltje.', 'Meng havermout, noten en melk, verdeel over de appel en bak 20 minuten op 190 °C.', 'Serveer met skyr.']),
  // Plantaardige lunchopties en diners zorgen voor vezels en lagere kassakosten.
  dish('linzensalade_cottage', 'Linzensalade met cottage cheese en volkoren toast', ['lunch'], 'no_cook', 8, [['linzen', 150], ['cottage_cheese', 175], ['tomaat', 150], ['komkommer', 100], ['volkorenbrood', 2], ['olijfolie', 3]], ['Spoel de linzen af en laat uitlekken.', 'Meng met gesneden tomaat, komkommer en olie.', 'Schep cottage cheese erover en serveer met het brood.'], ['peulvruchten']),
  dish('kikkererwt_wrap', 'Krokante kikkererwtenwrap met yoghurtdip', ['lunch'], 'pan', 10, [['kikkererwten', 150], ['volkoren_wraps', 1], ['skyr', 175], ['paprika', 100], ['spinazie', 75], ['olijfolie', 3], ['kruiden', 2]], ['Spoel de kikkererwten af, dep droog en bak 6 minuten met olie en kruiden.', 'Roer een deel van de kruiden met de skyr tot een dip.', 'Vul de wrap met spinazie, paprika, kikkererwten en de dip.'], ['peulvruchten']),
  dish('warme_tofu_sandwich', 'Warme tofusandwich met hummus en wortelsalade', ['lunch'], 'pan', 10, [['tofu', 200], ['volkorenbrood', 3], ['hummus', 30], ['wortel', 125], ['komkommer', 100], ['olijfolie', 3], ['kruiden', 2]], ['Bak plakken tofu met kruiden 4 minuten per kant in olie.', 'Rasp de wortel en snijd komkommer.', 'Beleg het brood met hummus en tofu; eet de groente erbij.']),
  dish('pasta_linzensoep', 'Tomaten-linzensoep met volkoren pasta en cottage cheese', ['lunch'], 'stovetop', 12, [['linzen', 175], ['volkoren_pasta', 40], ['passata', 175], ['wortel', 100], ['cottage_cheese', 150], ['ui', 50], ['kruiden', 2]], ['Doe passata, ui, wortel, kruiden en 250 ml water in een pan.', 'Voeg pasta toe en laat circa 12 minuten zacht koken.', 'Roer uitgelekte linzen erdoor, warm door en serveer met cottage cheese.'], ['peulvruchten']),
  dish('aardappel_bonensalade', 'Aardappel-bonensalade met frisse kwarkdressing', ['lunch'], 'stovetop', 12, [['krieltjes', 200], ['kidneybonen', 150], ['magere_kwark', 200], ['sperziebonen', 150], ['tomaat', 100], ['kruiden', 2]], ['Kook de krieltjes in 12–15 minuten gaar en sperziebonen 8 minuten.', 'Spoel de kidneybonen af en meng met de warme aardappel en groente.', 'Roer kruiden door kwark en schep als dressing erop.'], ['peulvruchten']),
  dish('brood_ei_hummus', 'Volkorenbrood met ei, hummus en rauwkost', ['lunch'], 'stovetop', 10, [['volkorenbrood', 3], ['eieren', 2], ['hummus', 40], ['wortel', 125], ['komkommer', 100], ['magere_kwark', 125]], ['Kook de eieren 8 minuten, koel af en pel.', 'Besmeer het brood met hummus en beleg met ei.', 'Eet de rauwkost en kwark erbij.']),
  dish('tofu_rijst_wok', 'Knapperige tofu met zilvervliesrijst en wokgroente', ['dinner'], 'pan', 12, [['tofu', 250], ['zilvervliesrijst', 60], ['wokgroente', 300], ['sojasaus', 10], ['olijfolie', 5]], ['Kook de rijst volgens de verpakking.', 'Dep tofu droog en bak blokjes in olie rondom goudbruin.', 'Roerbak de groente mee, voeg sojasaus toe en serveer met rijst.']),
  dish('linzen_bolognese', 'Volkoren pasta met linzenbolognese', ['dinner'], 'pan', 15, [['linzen', 200], ['volkoren_pasta', 70], ['passata', 200], ['wortel', 100], ['ui', 50], ['kaas_30', 25], ['olijfolie', 3], ['kruiden', 2]], ['Kook de pasta volgens de verpakking.', 'Bak fijngesneden ui en wortel 5 minuten in olie.', 'Voeg passata, linzen en kruiden toe, laat 10 minuten pruttelen en serveer met pasta en kaas.'], ['peulvruchten']),
  dish('kikkererwt_spinazie_curry', 'Milde kikkererwtencurry met spinazie en rijst', ['dinner'], 'pan', 12, [['kikkererwten', 200], ['tofu', 125], ['zilvervliesrijst', 50], ['spinazie', 200], ['passata', 125], ['ui', 50], ['olijfolie', 3], ['kruiden', 3]], ['Kook de rijst volgens de verpakking.', 'Bak ui, tofu en kruiden 5 minuten in olie.', 'Voeg kikkererwten, passata en spinazie toe en laat 8 minuten zacht koken.'], ['peulvruchten']),
  dish('gevulde_paprika_bonen', 'Gevulde paprika met bonen en cottage cheese', ['dinner'], 'oven', 12, [['paprika', 250], ['kidneybonen', 200], ['zilvervliesrijst', 50], ['cottage_cheese', 150], ['passata', 100], ['ui', 50], ['kruiden', 2]], ['Kook de rijst en halveer de paprika.', 'Meng rijst, uitgelekte bonen, ui, passata en kruiden en vul de paprika.', 'Verdeel cottage cheese erover en bak 20 minuten op 200 °C.'], ['peulvruchten']),
  dish('tofu_sate_broccoli', 'Tofusaté met broccoli, wortel en volkoren noedelstijl pasta', ['dinner'], 'pan', 15, [['tofu', 200], ['volkoren_pasta', 60], ['broccoli', 200], ['wortel', 100], ['pindakaas', 20], ['sojasaus', 5]], ['Kook pasta en broccoli afzonderlijk gaar.', 'Bak tofublokjes in een pan met antiaanbaklaag.', 'Roer pindakaas met sojasaus en heet water tot een saus. Schep met geraspte wortel, tofu en pasta door de broccoli.']),
  dish('groente_bonenstoof', 'Witte-stijl bonenstoof met aardappel en kwark', ['dinner'], 'stovetop', 15, [['kidneybonen', 200], ['krieltjes', 225], ['passata', 175], ['wortel', 150], ['ui', 75], ['magere_kwark', 200], ['olijfolie', 3], ['kruiden', 2]], ['Bak ui en wortel 5 minuten in olie.', 'Voeg aardappelblokjes, passata, kruiden en 150 ml water toe en stoof 15–20 minuten.', 'Warm de bonen mee en serveer met kwark.'], ['peulvruchten']),
  dish('frittata_broccoli_aardappel', 'Aardappel-broccolifrittata met cottage cheese', ['dinner'], 'pan', 15, [['krieltjes', 225], ['broccoli', 250], ['eieren', 2], ['cottage_cheese', 175], ['olijfolie', 3]], ['Kook aardappel en broccoli gaar en laat uitlekken.', 'Klop ei en cottage cheese los.', 'Doe alles met olie in een pan, dek af en bak op laag vuur tot het ei volledig gestold is.']),
  // Eenvoudige, verschillende snacks: fruit, rauwkost, zuivel, noten en een klein genietmoment.
  dish('noten_peer', 'Peer met ongezouten noten', ['snack'], 'no_cook', 1, [['peer', 1], ['ongezouten_noten', 20]], ['Was de peer. Eet met een afgewogen handje ongezouten noten.']),
  dish('appel_pindakaas_kwark', 'Appelpartjes met pindakaas-kwarkdip', ['snack'], 'no_cook', 3, [['appel', 1], ['pindakaas', 15], ['magere_kwark', 175]], ['Roer pindakaas door de kwark en dip de appelpartjes erin.']),
  dish('banaan_noten_skyr', 'Banaan met skyr en noten', ['snack'], 'no_cook', 2, [['banaan', 1], ['skyr', 200], ['ongezouten_noten', 15]], ['Snijd de banaan en verdeel met de noten over de skyr.']),
  dish('cottage_peer_noten', 'Cottage cheese met peer en noten', ['snack'], 'no_cook', 3, [['cottage_cheese', 175], ['peer', 1], ['ongezouten_noten', 15]], ['Snijd de peer en meng met cottage cheese en noten.']),
  dish('wortel_hummus_toast', 'Wortelstaafjes met hummus en volkoren toast', ['snack'], 'no_cook', 4, [['wortel', 150], ['hummus', 40], ['volkorenbrood', 1]], ['Snijd de wortel in staafjes. Dip in hummus en eet met geroosterd brood.']),
  dish('skyr_chocolade_aardbei', 'Skyr met aardbeien en een stukje pure chocolade', ['snack'], 'no_cook', 3, [['skyr', 250], ['aardbeien', 150], ['pure_chocolade', 10], ['ongezouten_noten', 15]], ['Verdeel aardbeien, fijngehakte chocolade en noten over de skyr.', 'De chocolade is een klein genietmoment binnen je dagdoel.'], ['genietmoment']),
  dish('kwark_banaan_cacao', 'Banaan met kwark en pure chocoladeschaafsel', ['snack'], 'no_cook', 3, [['magere_kwark', 250], ['banaan', 1], ['pure_chocolade', 10], ['ongezouten_noten', 15]], ['Meng banaan en kwark. Rasp de chocolade erboven en voeg noten toe.'], ['genietmoment']),
  dish('noten_appel', 'Appel en ongezouten noten', ['snack'], 'no_cook', 1, [['appel', 1], ['ongezouten_noten', 20]], ['Was de appel en eet met een afgewogen handje noten.']),
  dish('bessenshake', 'Kwark met hele blauwe bessen en melk', ['snack'], 'no_cook', 3, [['magere_kwark', 250], ['halfvolle_melk', 100], ['blauwe_bessen', 150]], ['Schep de hele bessen over de kwark. Drink de melk apart.']),
  dish('geroosterde_kikkererwten', 'Krokante kikkererwten met tomaat en kwarkdip', ['snack'], 'airfryer', 5, [['kikkererwten', 100], ['tomaat', 100], ['magere_kwark', 150], ['kruiden', 2]], ['Spoel de kikkererwten af, dep droog en meng met kruiden.', 'Bak 12–15 minuten in de airfryer op 190 °C.', 'Serveer met tomaat en kwarkdip.'], ['peulvruchten']),
  dish('pindakaas_banaan_brood', 'Volkoren boterham met pindakaas en banaan', ['snack'], 'no_cook', 2, [['volkorenbrood', 1], ['pindakaas', 15], ['banaan', 1]], ['Besmeer het brood met pindakaas en beleg met banaan.']),
  dish('skyr_peer_haver', 'Skyr met peer en geroosterde havervlokken', ['snack'], 'no_cook', 3, [['skyr', 225], ['peer', 1], ['havermout', 15]], ['Snijd de peer en leg met havervlokken op de skyr.']),
  dish('kwark_noten_bessen', 'Kwark met blauwe bessen en noten', ['snack'], 'no_cook', 2, [['magere_kwark', 225], ['blauwe_bessen', 150], ['ongezouten_noten', 15]], ['Schep de bessen en noten over de kwark.']),
  dish('hummus_bonensalade', 'Bonensalade met hummus en komkommer', ['snack'], 'no_cook', 4, [['kidneybonen', 100], ['hummus', 25], ['komkommer', 100]], ['Spoel de bonen af en laat uitlekken. Meng met komkommer en hummus.'], ['peulvruchten']),
);

export const builtinRecipes: Recipe[] = [...recipeData.map((recipe) => ({ ...recipe, source: 'builtin' as const, image: recipe.image ?? ingredientMap.get(recipe.ingredients[0].ingredientId)?.image })), ...discoveryRecipes];
