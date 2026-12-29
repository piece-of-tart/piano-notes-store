# Бесплатная классика

В каталоге 110 изданий для клавишных, включая отдельные части циклов. PDF формата A4 и MIDI каждой пьесы взяты из одной карточки [The Mutopia Project](https://www.mutopiaproject.org/). В карточке и в самой партитуре указано [Public Domain](https://www.mutopiaproject.org/legal.html#publicdomain). Наборщики передали свой вклад в общественное достояние. Печатные источники датируются XIX веком и началом XX века, самое позднее издание относится к 1930 году.

Файлы сохранены без изменений, включая сведения о наборщиках в PDF. Русские названия и уровни относятся к витрине Pianoforma. При запуске сервер берёт файлы из сборки и готовит исполнение для плеера. Для двух финалов сонат, девяти миниатюр, прелюдии Шопена и двух пьес Шумана исполнение настроено отдельно. Ещё в 60 записях с одинаковой силой всех нажатий добавлена [редакторская динамика](../../../docs/research/piano-voicing.md). Время и высота каждой ноты, длительность и педаль сохранены. Обращаться к Mutopia при запуске или прослушивании не нужно.

## Как проверить издание

В [catalog.json](catalog.json) у каждой пары есть постоянный номер `number`, печатный источник `source` и идентификатор `mutopia`. Подставьте значение `mutopia` в конец адреса `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=`. В разделе Download выберите MIDI file и A4 PDF. Например, файлы [13.pdf](13.pdf) и [13.mid](13.mid) соответствуют [«К Элизе», № 931](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931), изданию Breitkopf & Härtel 1888 года.

Для десяти пьес из «Нотной тетради Анны Магдалены Бах» сохранены номера BWV Anh. 113, 116, 117a, 118–121 и 126–128. В каталоге стоит «Неизвестный автор», поскольку авторство этих пьес точно не установлено. См. [комментарии к рукописи](https://www.move.com.au/download/anna-magdalena-bachs-book#page=10) и [обсуждение атрибуции марша и полонеза](https://cpebach.org/pdfs/introductions/I-8-2-Intro.pdf#page=9).

В карточке раскройте «Источник нот» под кнопками загрузки. Название издательства и ссылка на Mutopia берутся из того же файла, что и данные для загрузки каталога. У учебных версий указана «Основа переложения». Сведения об общественном достоянии относятся к указанному источнику.

## Дополнение каталога

Номера 101–105 и 128–130 заняты [переложениями](../arrangements/README.md). Порядок частей задаётся в [сборниках](../../../web/src/cycles.ts) независимо от номеров файлов.

| Номера | Произведение и карточка Mutopia | Печатный источник |
|---|---|---|
| 106, 107 | Петцольд, менуэты [BWV Anh. 114](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=75) и [115](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=76) | [Bach-Gesellschaft, 43.2, 1894](https://imslp.org/wiki/Notebook_for_Anna_Magdalena_Bach_%28Bach,_Johann_Sebastian%29) |
| 108 | Моцарт, [менуэт KV 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1770) | [Breitkopf & Härtel, 1878, W.A.M. 2.4](https://imslp.org/wiki/Minuet_in_F_major,_K.2_%28Mozart,_Wolfgang_Amadeus%29) |
| 109, 110 | Бетховен, соната № 8, части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=299) и [III](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=296) | Schirmer, 1894 и Berners, 1908 для I части, Berners, 1908 для III |
| 111, 112 | Бетховен, [соната № 19, II](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=913) и [соната № 20, I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=776) | Breitkopf & Härtel, 1862–1865 |
| 113, 114 | Шуберт, D 899, экспромты [№ 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1192) и [№ 4](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1552) | Breitkopf & Härtel, 1888 |
| 115 | Шопен, [Этюд, соч. 10 № 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=508) | Peters, ред. Шольца, 1900 |
| 116–119 | Джоплин, [Peacherine Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=335), [Sun Flower Slow Drag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=465) со Скоттом Хейденом, [Search-Light Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=275) и [Sugar Cane](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=467) | Воспроизведения первых изданий 1901, 1901, 1907 и 1908 годов |
| 120 | Джоплин, [Pineapple Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1899) | Seminary Music Co., 1908 |
| 121 | Бетховен, [«Аппассионата», соч. 57, III часть](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=937) | Breitkopf & Härtel, 1862–1865 |
| 122 | Шопен, [соната № 2, соч. 35, IV часть](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1727) | Peters, ред. Германа Шольца, около 1900 |
| 123, 124 | Менуэты [BWV Anh. 113](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=74) и [116](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=77) | Bach-Gesellschaft, Bd. 43.2, Breitkopf & Härtel, 1894 |
| 125 | Гендель, [Менуэт II (Трио)](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=158) | Edition Schott, 1930 |
| 126 | [Мюзет ре мажор, BWV Anh. 126](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=79) | Bach-Gesellschaft, Bd. 43.2, Breitkopf & Härtel, 1894 |
| 127 | Черни, [Восьмитактовое упражнение № 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2060) | Edition Peters, Leipzig, [1888], № 6990–6993 |

В PDF № 123, 124 и 126 напечатано имя И. С. Баха. В [указателе IMSLP](https://imslp.org/wiki/List_of_works_by_Johann_Sebastian_Bach) авторство Баха для всех трёх номеров указано как сомнительное. Витрина даёт пояснение при раскрытии источника и показывает «Неизвестный автор». Дата и издатель сверены по [описанию тома 43.2](https://imslp.org/wiki/Notebook_for_Anna_Magdalena_Bach_%28Bach%2C_Johann_Sebastian%29).

Гендель, № 125, образует пару с [Менуэтом I ре минор, № 53](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=157). У [ещё одного менуэта ре мажор, № 77](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=161) другие начало и длина. В каталоге сохранены три самостоятельные пьесы.

В обоих менуэтах BWV Anh. 114 и 115 в PDF сохранено имя Баха и указана атрибуция Петцольду. Витрина следует атрибуции [Нидерландского баховского общества](https://www.bachvereniging.nl/en/bwv/bwv-114-115-anhang). Начальную сложность подтверждают оценки Henle для [менуэтов Петцольда](https://www.henle.de/us/Notebook-for-Anna-Magdalena-Bach/HN-1349) и [KV 2 Моцарта](https://www.henle.de/en/Easy-Piano-Pieces-Classical-and-Romantic-Period-Volume-I/HN-134).

## Рояль и повторы

В заголовке [122.pdf](122.pdf) написано «4. Satz». Издание содержит все четыре страницы финала Presto. У Бетховена весь файл [121.pdf](121.pdf) занимает третья часть сонаты, 16 страниц. На титульных страницах и в результатах поиска указаны части.

В обоих MIDI каждая атака имеет одну и ту же максимальную силу 127. Для встроенного плеера [редакторские кривые](../finale.go) передают тихую линию в октавах у Шопена, контраст вступления и пассажей у Бетховена и выход к Presto. Это интерпретация Pianoforma. Моменты атак и снятий, высоты и темп сохранены. У Шопена каналы правой и левой руки перенумерованы для раздельного воспроизведения. Джоплин уже содержит 15 разных значений силы, запись звучит с исходными параметрами. Экспорт PDF и MIDI во всех трёх случаях побайтово соответствует скачанным файлам Mutopia.

В [таблице перелистывания](../../../web/src/reader/classicalTurns.json) каждой паре времени и страницы соответствует начало раздела записи. Единица времени — миллисекунда. Сначала по PDF проверены начальные такты страниц, затем они сопоставлены с развёрнутыми повторами и вольтами в исходниках LilyPond того же издания.

| № | Первые такты печатных страниц | Возвраты в записи |
|---|---|---|
| 120 | 1, 17, 40, 65 | В 0:24 на первую страницу и в 2:00 на третью. |
| 121 | 1, 27, 47, 67, 90, 110, 130, 152, 177, 211, 235, 255, 277, 300, 323, 348 | В 4:34,925 к такту 118 на шестую страницу и в 7:30,603 к Presto на четырнадцатую. |
| 122 | 1, 16, 37, 58 | Четыре страницы подряд. |

[Тест](../finale_test.go) сверяет контрольные суммы, события и привязку переходов к атакам. При смене источника нужно заново сопоставить страницы, повторы и партии.

В [двух пьесах Шумана](../schumann.go) при заполнении демонстрационного каталога плеер получает отдельную динамику для верхнего голоса, баса и внутренних голосов. Уровень мелодии учитывает удерживаемые клавиши верхнего стана. У № 19 на такте 20 начинается второй лист. Границы [упражнений](../../../web/src/schumann.json) привязаны к исходному времени MIDI, скачиваемые файлы не меняются.

В [девяти миниатюрах](../miniatures.go) сила нажатия зависит от фразы и доли такта. В записях № 53, 106–108 и 123–126 исходная сила одинакова на каждой ноте. В BWV Anh. 116 бас отвечает мелодии в чётных тактах начала, в мюзете скачки по октавам звучат тише мелодии. В упражнении Черни № 127 учтены crescendo с третьего такта и forte с пятого. Редакция меняет только силу атак в плеере. [Тесты](../miniatures_test.go) сверяют события с оригиналом и проверяют десять упражнений по тактам.

## Как читать уровни

| Значение `level` | Ориентир при разучивании | Пример |
|---|---|---|
| 1 · Начальный | Короткие фразы, простое сопровождение или два ясно различимых голоса | [Старинная французская песенка](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2080) |
| 2 · Средний | Смена позиций, подвижный аккомпанемент, самостоятельное движение рук | [К Элизе](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931) |
| 3 · Сложный | Беглые пассажи, многоголосие, широкие скачки либо требовательная к балансу и педали фактура | [Лунный свет](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1778) |

Уровень оценивает всё издание, в том числе самые трудные такты. В каталоге каждая пьеса встречается один раз. Для частей сонат в названии указана конкретная часть.
