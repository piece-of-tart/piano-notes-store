package market

import (
	"slices"
	"strings"
)

func validGenre(tag string) bool {
	switch tag {
	case "classical", "waltz", "dance", "study", "prelude", "sonata", "ragtime",
		"minimalism", "horror", "calm", "lyrical", "dramatic", "bright", "energetic":
		return true
	}
	return false
}

func publicationGenres(tags []string) ([]string, error) {
	// Omitted fields from older clients preserve tags on edits. A single
	// empty multipart field explicitly clears the selection.
	if len(tags) == 1 && tags[0] == "" {
		return []string{}, nil
	}
	if len(tags) > 5 {
		return nil, invalid("Выберите до пяти жанров и настроений")
	}
	for i, tag := range tags {
		if !validGenre(tag) || slices.Contains(tags[:i], tag) {
			return nil, invalid("Выберите жанры и настроения из списка без повторов")
		}
	}
	return tags, nil
}

// DemoGenres returns a fresh selection for the stable number of the base
// piece. Arrangements share the original's tags regardless of difficulty.
func DemoGenres(number int) []string {
	return strings.Fields(demoGenres[number])
}

// The first tag is the most distinctive one to show on a compact card.
// "horror" is a listening cue for a tense scene and "minimalism" describes
// the spare, repeating texture of selected studio pieces.
var demoGenres = map[int]string{
	1:  "calm lyrical",            // Лунная дорожка
	2:  "minimalism calm bright",  // Сады Киото
	3:  "energetic dramatic",      // Северное сияние
	4:  "waltz dance lyrical",     // Осенний вальс
	5:  "minimalism calm lyrical", // Море в тумане
	6:  "minimalism calm lyrical", // Снег за окном
	7:  "waltz dance bright",      // Вечерний Париж
	8:  "bright energetic",        // Рассвет в горах
	9:  "study energetic bright",  // Этюд до мажор
	10: "minimalism calm bright",  // Тихая гавань
	11: "energetic lyrical",       // Весенний дождь
	12: "calm minimalism lyrical", // Колыбельная

	13:  "lyrical classical",                           // К Элизе
	14:  "lyrical calm classical",                      // Старинная французская песенка
	15:  "calm lyrical classical",                      // Лунный свет
	16:  "prelude dramatic lyrical classical",          // Шопен, ми минор
	17:  "study bright classical",                      // Искренность
	18:  "horror dramatic energetic classical",         // В пещере горного короля
	19:  "calm lyrical classical",                      // Грёзы
	20:  "bright calm lyrical classical",               // В мае
	21:  "prelude horror dramatic energetic classical", // BWV 847
	22:  "ragtime dance bright classical",              // Артист эстрады
	23:  "dance bright classical",                      // Менуэт, BWV Anh. 118
	24:  "lyrical calm classical",                      // Венецианская песня гондольера
	25:  "sonata energetic bright classical",           // KV 309
	26:  "calm lyrical classical",                      // Утренняя молитва
	27:  "waltz dance lyrical classical",               // Шопен, си минор
	28:  "study energetic classical",                   // Арабеска Бургмюллера
	29:  "energetic bright classical",                  // Дерзость
	30:  "lyrical calm classical",                      // Экспромт, D 899 № 3
	31:  "energetic classical",                         // Музыкальный момент № 3
	32:  "dance dramatic classical",                    // Полонез, BWV Anh. 119
	33:  "study dramatic energetic classical",          // Революционный этюд
	34:  "lyrical calm bright classical",               // О чужих странах и людях
	35:  "study calm lyrical classical",                // Пастораль
	36:  "sonata lyrical calm classical",               // Патетическая, Adagio cantabile
	37:  "dance lyrical classical",                     // Менуэт, BWV Anh. 120
	38:  "bright energetic classical",                  // Марш деревянных солдатиков
	39:  "lyrical bright classical",                    // Арабеска № 1 Дебюсси
	40:  "study bright energetic classical",            // Черни, соч. 840 № 1
	41:  "bright lyrical classical",                    // Колокольчик
	42:  "lyrical calm classical",                      // Интермеццо Брамса
	43:  "study bright classical",                      // Маленькое собрание
	44:  "dance bright classical",                      // Гавот
	45:  "horror energetic dramatic classical",         // Шествие гномов
	46:  "dance sonata bright classical",               // Менуэт, Hob. XVI:27
	47:  "study bright lyrical classical",              // Невинность
	48:  "prelude bright energetic classical",          // Скрябин, до мажор
	49:  "dramatic lyrical classical",                  // Смерть Озе
	50:  "dance dramatic classical",                    // Менуэт, BWV Anh. 121
	51:  "dance energetic classical",                   // Жига
	52:  "study energetic bright classical",            // Черни, соч. 840 № 2
	53:  "dance lyrical classical",                     // Менуэт ре минор Генделя
	54:  "ragtime dance energetic bright classical",    // Кленовый лист
	55:  "study energetic classical",                   // Успехи
	56:  "prelude dramatic energetic classical",        // BWV 851
	57:  "lyrical calm classical",                      // Нежные жалобы
	58:  "dance bright classical",                      // Полонез, BWV Anh. 117a
	59:  "study energetic bright classical",            // Шопен, соч. 10 № 1
	60:  "dance bright classical",                      // Менуэт, WoO 82
	61:  "study bright energetic classical",            // Чистый ручей
	62:  "energetic dramatic classical",                // Экспромт, D 899 № 2
	63:  "dance dramatic classical",                    // Полонез, BWV Anh. 128
	64:  "bright lyrical classical",                    // Полное счастье
	65:  "study energetic bright classical",            // Чёрные клавиши
	66:  "sonata calm lyrical classical",               // Сонатина Кулау
	67:  "study lyrical classical",                     // Черни, соч. 840 № 3
	68:  "prelude bright energetic classical",          // BWV 848
	69:  "study bright lyrical classical",              // Грация
	70:  "lyrical calm classical",                      // Песня горца
	71:  "sonata calm lyrical classical",               // KV 457, Adagio
	72:  "bright energetic classical",                  // Марш, BWV Anh. 127
	73:  "sonata lyrical classical",                    // Бетховен, № 19, Andante
	74:  "dramatic horror classical",                   // Фуга, BWV 849
	75:  "study energetic classical",                   // Охота
	76:  "dance energetic bright classical",            // Полька «Гром и молнии»
	77:  "dance bright classical",                      // Менуэт ре мажор Генделя
	78:  "dance energetic classical",                   // Тамбурин
	79:  "study lyrical classical",                     // Шопен, соч. 25 № 1
	80:  "study lyrical bright classical",              // Нежный цветок
	81:  "lyrical calm classical",                      // Песня без слов
	82:  "bright energetic classical",                  // Свадебный день в Трольхаугене
	83:  "study energetic dramatic classical",          // Черни, соч. 840 № 4
	84:  "sonata bright classical",                     // Сонатина Генделя
	85:  "study bright energetic classical",            // Трясогузка
	86:  "prelude dramatic lyrical classical",          // BWV 849
	87:  "sonata dance bright classical",               // Бетховен, № 20, Tempo di Menuetto
	88:  "calm lyrical classical",                      // Утешение, мексиканская серенада Джоплина
	89:  "study dramatic energetic classical",          // Прощание
	90:  "dance sonata bright classical",               // Менуэт, Hob. XVI:28
	91:  "prelude bright energetic classical",          // BWV 850
	92:  "study lyrical classical",                     // Утешение Бургмюллера
	93:  "sonata lyrical classical",                    // Бетховен, № 25, Andante
	94:  "dance energetic classical",                   // Дикари
	95:  "dance waltz study bright classical",          // Штирийский танец, Tempo di Valse
	96:  "prelude calm lyrical classical",              // BWV 854
	97:  "horror study dramatic classical",             // Баллада, misterioso
	98:  "study lyrical classical",                     // Нежная жалоба
	99:  "study bright energetic classical",            // Болтушка
	100: "study dramatic energetic classical",          // Беспокойство

	106: "dance bright classical",                     // Петцольд, соль мажор
	107: "dance lyrical calm classical",               // Петцольд, соль минор
	108: "dance bright calm classical",                // Моцарт, KV 2
	109: "sonata dramatic energetic classical",        // Патетическая, I
	110: "sonata energetic dramatic classical",        // Патетическая, III
	111: "sonata bright energetic classical",          // Соната № 19, II
	112: "sonata bright lyrical classical",            // Соната № 20, I
	113: "dramatic lyrical classical",                 // Экспромт, D 899 № 1
	114: "energetic lyrical classical",                // Экспромт, D 899 № 4
	115: "study energetic classical",                  // Шопен, соч. 10 № 2
	116: "ragtime dance bright classical",             // Peacherine Rag
	117: "ragtime dance bright classical",             // Sun Flower Slow Drag
	118: "ragtime dance energetic classical",          // Search-Light Rag
	119: "ragtime dance energetic bright classical",   // Sugar Cane
	120: "ragtime dance energetic bright classical",   // Pineapple Rag
	121: "sonata dramatic energetic classical",        // Аппассионата, III
	122: "sonata energetic dramatic horror classical", // Шопен, Соната № 2, IV
	123: "dance bright classical",                     // Менуэт, BWV Anh. 113
	124: "dance bright classical",                     // Менуэт, BWV Anh. 116
	125: "dance calm classical",                       // Гендель, Menuet II (Trio)
	126: "dance bright energetic classical",           // Мюзет, BWV Anh. 126
	127: "study energetic classical",                  // Черни, соч. 821 № 1
	131: "study energetic classical",                  // Черни, соч. 821 № 2
	132: "study energetic classical",                  // Черни, соч. 821 № 3
	133: "study energetic classical",                  // Черни, соч. 821 № 4
	134: "study lyrical classical",                    // Черни, соч. 821 № 5
	135: "study lyrical classical",                    // Черни, соч. 821 № 6
	136: "study lyrical classical",                    // Черни, соч. 821 № 7
	137: "study energetic classical",                  // Черни, соч. 821 № 8
	138: "study lyrical classical",                    // Черни, соч. 821 № 9
	139: "study energetic classical",                  // Черни, соч. 821 № 10
	140: "study energetic classical",                  // Черни, соч. 821 № 11
	141: "study energetic classical",                  // Черни, соч. 821 № 12
	142: "study energetic classical",                  // Черни, соч. 821 № 13
	143: "study energetic classical",                  // Черни, соч. 821 № 14
	144: "study energetic classical",                  // Черни, соч. 821 № 15
	145: "study energetic classical",                  // Черни, соч. 821 № 16
	146: "study energetic classical",                  // Черни, соч. 821 № 17
	147: "study energetic classical",                  // Черни, соч. 821 № 18
	148: "study energetic classical",                  // Черни, соч. 821 № 19
	149: "dramatic classical",                         // Гендель, Увертюра соль минор
	150: "dance energetic classical",                  // Гендель, Антре соль минор
	151: "energetic classical",                        // Гендель, Токката соль минор
	152: "bright classical",                           // Гендель, Фуга соль мажор
	153: "bright energetic classical",                 // Гендель, Концерт соль мажор
	154: "prelude dramatic classical",                 // Гендель, Прелюдия ре минор
	155: "energetic dramatic classical",               // Гендель, Аллегро ре минор
	156: "lyrical bright classical",                   // Гендель, Ария си-бемоль мажор
	157: "dance bright classical",                     // Гендель, Менуэт I фа мажор
	158: "dance lyrical calm classical",               // Гендель, Менуэт II фа минор (Трио)
	159: "lyrical classical",                          // Гендель, Ария с вариациями фа мажор
	160: "dance calm classical",                       // Гендель, Аллеманда ля минор
	161: "dance bright classical",                     // Гендель, Паспье ля мажор
	162: "dance lyrical classical",                    // Гендель, Менуэт ля минор (Трио)
	163: "study lyrical classical",                    // Бах, инвенция № 2
	164: "study bright classical",                     // Бах, инвенция № 3
	165: "study dramatic classical",                   // Бах, инвенция № 4
	166: "study energetic classical",                  // Бах, инвенция № 5
	167: "study lyrical classical",                    // Бах, инвенция № 7
	168: "study energetic classical",                  // Бах, инвенция № 8
	169: "study bright classical",                     // Бах, инвенция № 10
	170: "study lyrical classical",                    // Бах, инвенция № 11
	171: "study energetic classical",                  // Бах, инвенция № 13
	172: "study lyrical classical",                    // Бах, инвенция № 14
	173: "study energetic classical",                  // Бах, инвенция № 15
	174: "study bright classical",                     // Бах, BWV 994
	175: "prelude study energetic classical",          // Бах, BWV 926
	176: "prelude study bright classical",             // Бах, BWV 928
	177: "calm lyrical classical",                     // Бах, BWV 512
	178: "prelude calm lyrical classical",             // Бах, BWV 691
	179: "sonata bright energetic classical",          // Соната соль мажор, Hob. XVI:27. I. Allegro con brio
	180: "sonata bright energetic classical",          // Соната соль мажор, Hob. XVI:27. III. Presto
	181: "sonata bright lyrical classical",            // Соната ми-бемоль мажор, Hob. XVI:28. I. Allegro moderato
	182: "sonata bright energetic classical",          // Соната ми-бемоль мажор, Hob. XVI:28. III. Presto
	183: "sonata bright energetic classical",          // Сонатина, соч. 20 № 1. I. Allegro
	184: "sonata bright energetic classical",          // Сонатина, соч. 20 № 1. III. Rondo. Allegro
	185: "sonata dramatic energetic classical",        // Соната до минор, KV 457. I. Molto allegro
	186: "sonata dramatic energetic classical",        // Соната до минор, KV 457. III. Allegro assai
	187: "sonata bright energetic classical",          // Соната № 25. I. Presto alla tedesca
	188: "sonata bright energetic classical",          // Соната № 25. III. Vivace
	189: "dramatic lyrical classical",                 // Шуберт, D 935 № 1
	190: "dance calm lyrical classical",               // Шуберт, D 935 № 2
	191: "lyrical bright classical",                   // Шуберт, D 935 № 3
	192: "dramatic energetic classical",               // Шуберт, D 935 № 4
	193: "study lyrical classical",                    // Черни, соч. 840 № 5
	194: "study lyrical classical",                    // Черни, соч. 840 № 6
	195: "study energetic classical",                  // Черни, соч. 840 № 7
	196: "study energetic classical",                  // Черни, соч. 840 № 8
	197: "study lyrical classical",                    // Черни, соч. 840 № 9
	198: "study lyrical classical",                    // Черни, соч. 840 № 10
	199: "study dramatic classical",                   // Шопен, соч. 10 № 9
	200: "study energetic classical",                  // Шопен, соч. 25 № 2
	201: "sonata bright energetic classical",          // Бетховен, соната № 6, I
	202: "sonata dance dramatic classical",            // Бетховен, соната № 6, II
	203: "sonata bright energetic classical",          // Бетховен, соната № 6, III
	204: "sonata lyrical bright classical",            // Бетховен, соната № 24, I
	205: "sonata bright energetic classical",          // Бетховен, соната № 24, II
	206: "sonata dramatic energetic classical",        // Бетховен, соната № 27, I
	207: "sonata calm lyrical classical",              // Бетховен, соната № 27, II
	208: "bright energetic classical",                 // Фуга, BWV 848
	209: "dramatic classical",                         // Фуга, BWV 851
	210: "prelude calm lyrical classical",             // Прелюдия, BWV 853
	211: "dramatic classical",                         // Фуга, BWV 853
	212: "prelude lyrical energetic classical",        // Прелюдия, BWV 855
	213: "energetic classical",                        // Фуга, BWV 855
	214: "prelude bright energetic classical",         // Прелюдия, BWV 856
	215: "dance bright classical",                     // Фуга, BWV 856
	216: "prelude calm lyrical classical",             // Прелюдия, BWV 861
	217: "dramatic classical",                         // Фуга, BWV 861
	218: "prelude bright classical",                   // Прелюдия, BWV 862
	219: "lyrical classical",                          // Фуга, BWV 862
	220: "sonata dramatic energetic classical",        // Бетховен, соната № 1, I
	221: "sonata dance lyrical classical",             // Бетховен, соната № 1, III
	222: "sonata dramatic energetic classical",        // Бетховен, соната № 1, IV
	223: "sonata dramatic energetic classical",        // Бетховен, соната № 5, I
	224: "sonata dramatic energetic classical",        // Бетховен, соната № 5, III
	225: "sonata dramatic classical",                  // Бетховен, соната № 17, I
	226: "sonata lyrical calm classical",              // Бетховен, соната № 17, II
	227: "sonata dramatic energetic classical",        // Бетховен, соната № 32, I
	228: "prelude dramatic classical",                 // Бетховен, WoO 55
	229: "bright energetic classical",                 // Бетховен, Op. 76
	230: "bright energetic classical",                 // Бетховен, WoO 78
	231: "lyrical dramatic classical",                 // Гендель, HWV 584
	232: "sonata bright classical",                    // Скарлатти, соната до мажор
	233: "lyrical bright classical",                   // К. Ф. Э. Бах, рондо
	234: "sonata bright energetic classical",          // Клементи, соч. 36 № 1
	235: "waltz dance bright classical",               // Брамс, соч. 39 № 10
	236: "lyrical dramatic classical",                 // Мендельсон, соч. 19 № 5
	237: "dramatic classical",                         // Моцарт, KV 153
}
