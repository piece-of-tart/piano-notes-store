# Бесплатная классика

В каталоге 217 изданий для клавишных, включая отдельные части циклов. PDF формата A4 и MIDI каждой пьесы взяты из одной карточки [The Mutopia Project](https://www.mutopiaproject.org/). В карточке и в самой партитуре указано [Public Domain](https://www.mutopiaproject.org/legal.html#publicdomain). Наборщики передали свой вклад в общественное достояние. Печатные источники датируются XIX веком и началом XX века, самое позднее издание относится к 1930 году.

Все PDF сохранены без изменений, включая сведения о наборщиках. В сонатине Клементи три исходных файла MIDI объединены в один. Остальные MIDI взяты из источника без изменений. Русские названия и уровни относятся к витрине Pianoforma. Команда `piano seed` читает файлы с диска и готовит исполнение для плеера. Для двух финалов сонат, девяти миниатюр, прелюдии Шопена и двух пьес Шумана исполнение настроено отдельно. Ещё в 144 записях с одинаковой силой всех нажатий добавлена [редакторская динамика](../../../docs/piano-voicing.md). Время и высота каждой ноты, длительность и педаль сохранены. Обращаться к Mutopia при запуске или прослушивании не нужно.

## Как проверить издание

В [catalog.json](catalog.json) у каждой пары есть постоянный номер `number`, печатный источник `source` и идентификатор `mutopia`. Подставьте значение `mutopia` в конец адреса `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=`. В разделе Download выберите MIDI file и A4 PDF. У Клементи вместо отдельного MIDI доступен архив трёх частей. Например, файлы [13.pdf](13.pdf) и [13.mid](13.mid) соответствуют ["К Элизе", No. 931](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931), изданию Breitkopf & Haertel 1888 года.

Для десяти пьес из "Нотной тетради Анны Магдалены Бах" сохранены номера BWV Anh. 113, 116, 117a, 118-121 и 126-128. В каталоге стоит "Неизвестный автор", поскольку авторство этих пьес точно не установлено. См. [комментарии к рукописи](https://www.move.com.au/download/anna-magdalena-bachs-book#page=10) и [обсуждение атрибуции марша и полонеза](https://cpebach.org/pdfs/introductions/I-8-2-Intro.pdf#page=9).

В карточке раскройте "Источник нот" под кнопками загрузки. Название издательства и ссылка на Mutopia берутся из того же файла, что и данные для загрузки каталога. У учебных версий указана "Основа переложения". Сведения об общественном достоянии относятся к указанному источнику.

## Дополнение каталога

Номера 101-105 и 128-130 заняты [переложениями](../arrangements/README.md). Порядок частей задаётся в [сборниках](../../../web/src/cycles.ts) независимо от номеров файлов.

| Номера | Произведение и карточка Mutopia | Печатный источник |
|---|---|---|
| 106, 107 | Петцольд, менуэты [BWV Anh. 114](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=75) и [115](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=76) | [Bach-Gesellschaft, 43.2, 1894](https://imslp.org/wiki/Notebook_for_Anna_Magdalena_Bach_%28Bach,_Johann_Sebastian%29) |
| 108 | Моцарт, [менуэт KV 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1770) | [Breitkopf & Haertel, 1878, W.A.M. 2.4](https://imslp.org/wiki/Minuet_in_F_major,_K.2_%28Mozart,_Wolfgang_Amadeus%29) |
| 109, 110 | Бетховен, соната No. 8, части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=299) и [III](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=296) | Schirmer, 1894 и Berners, 1908 для I части, Berners, 1908 для III |
| 111, 112 | Бетховен, [соната No. 19, II](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=913) и [соната No. 20, I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=776) | Breitkopf & Haertel, 1862-1865 |
| 113, 114 | Шуберт, D 899, экспромты [No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1192) и [No. 4](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1552) | Breitkopf & Haertel, 1888 |
| 115 | Шопен, [Этюд, соч. 10 No. 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=508) | Peters, ред. Шольца, 1900 |
| 116-119 | Джоплин, [Peacherine Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=335), [Sun Flower Slow Drag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=465) со Скоттом Хейденом, [Search-Light Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=275) и [Sugar Cane](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=467) | Воспроизведения первых изданий 1901, 1901, 1907 и 1908 годов |
| 120 | Джоплин, [Pineapple Rag](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1899) | Seminary Music Co., 1908 |
| 121 | Бетховен, ["Аппассионата", соч. 57, III часть](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=937) | Breitkopf & Haertel, 1862-1865 |
| 122 | Шопен, [соната No. 2, соч. 35, IV часть](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1727) | Peters, ред. Германа Шольца, около 1900 |
| 123, 124 | Менуэты [BWV Anh. 113](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=74) и [116](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=77) | Bach-Gesellschaft, Bd. 43.2, Breitkopf & Haertel, 1894 |
| 125 | Гендель, [Менуэт II (Трио)](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=158) | Edition Schott, 1930 |
| 126 | [Мюзет ре мажор, BWV Anh. 126](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=79) | Bach-Gesellschaft, Bd. 43.2, Breitkopf & Haertel, 1894 |
| 127 | Черни, [Восьмитактовое упражнение No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2060) | Edition Peters, Leipzig, [1888], No. 6990-6993 |
| 131-148 | Черни, соч. 821, от [No. 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2061) до [No. 19](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2085) | Edition Peters, Leipzig, [1888], No. 6990-6993 |
| 149-162 | Гендель, "Эйлсфордские пьесы", от [Увертюры](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=149) до [Менуэта ля минор](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=168), кроме уже изданных No. 29, 44, 53, 77 и 125 | Edition Schott, 1930 |
| 163-173 | Бах, двухголосные инвенции No. [2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=58), 3-5, 7, [8](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=61), 10, 11, 13-[15](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=68) | [Bach-Gesellschaft, Bd. 3](https://katalog.slub-dresden.de/id/0-1089569882), Breitkopf & Haertel, Leipzig, 1853 |
| 174-176 | Тетрадь Вильгельма Фридемана Баха. [Applicatio](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=66) и прелюдии [BWV 926](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=69) и [BWV 928](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=63) | Bach-Gesellschaft, Bd. 36, Breitkopf & Haertel, Leipzig, 1890 |
| 177, 178 | Тетрадь Анны Магдалены Бах. [Хорал BWV 512](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1010) и [хоральная прелюдия BWV 691](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1616) | Bach-Gesellschaft, Bd. 43.2, Breitkopf & Haertel, Leipzig, 1894 |
| 179-182 | Гайдн, первые части и финалы сонат [Hob. XVI:27](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=185) и [Hob. XVI:28](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=210) | C. F. Peters, 1880-е |
| 183, 184 | Кулау, сонатина соч. 20 No. 1. [Allegro](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=232) и [рондо](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=234) | B. Schott's Soehnen, XIX век |
| 185, 186 | Моцарт, соната до минор, KV 457. [Molto allegro](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=356) и [Allegro assai](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=358) | Schirmer, 1918 и Breitkopf & Haertel, 1878 |
| 187, 188 | Бетховен, соната No. 25. [Presto alla tedesca](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=955) и [Vivace](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=957) | Breitkopf & Haertel, 1862-1865 |
| 189-192 | Шуберт, D 935, соч. 142. Экспромты [No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1194), [No. 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1195), [No. 3](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1721) и [No. 4](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1689) | Breitkopf & Haertel, 1888 |
| 193-198 | Черни, Мелодические этюды, соч. 840, от [No. 5](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2150) до [No. 10](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2177) | Schott, Mainz, [1855], No. 13253 |
| 199, 200 | Шопен, два этюда фа минор. [Соч. 10 No. 9](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=484) и [соч. 25 No. 2](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=757) | Peters, ред. Шольца, 1900 |
| 201-203 | Бетховен, соната No. 6 фа мажор, соч. 10 No. 2. [Allegro](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=992), [Allegretto](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=993) и [Presto](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=994) | Breitkopf & Haertel, 1862-1865 |
| 204, 205 | Бетховен, соната No. 24 фа-диез мажор, соч. 78. Части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1137) и [II](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1161) | Breitkopf & Haertel, 1862-1865 |
| 206, 207 | Бетховен, соната No. 27 ми минор, соч. 90. Части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=906) и [II](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=909) | Breitkopf & Haertel, 1862-1865 |
| 208, 209 | Бах, ХТК I. Фуги [BWV 848](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=569) и [BWV 851](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=988) | Bach-Gesellschaft, т. 14, Breitkopf & Haertel, 1866 |
| 210-215 | Бах, ХТК I. BWV 853 ([прелюдия](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=563), [фуга](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=597)), BWV 855 ([прелюдия](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=545), [фуга](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=546)), BWV 856 ([прелюдия](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=963), [фуга](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=964)) | Bach-Gesellschaft, т. 14, Breitkopf & Haertel, 1866 |
| 216-219 | Бах, ХТК I. BWV 861 ([прелюдия](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=806), [фуга](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=805)) и BWV 862 ([прелюдия](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1045), [фуга](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1375)) | Bach-Gesellschaft, т. 14, Breitkopf & Haertel, 1866 |
| 220-222 | Бетховен, соната No. 1 фа минор, соч. 2 No. 1. Части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1211), [III](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1276) и [IV](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1277) | Breitkopf & Haertel, 1862-1865 |
| 223, 224 | Бетховен, соната No. 5 до минор, соч. 10 No. 1. Части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=778) и [III](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=779) | Breitkopf & Haertel, 1862-1865 |
| 225, 226 | Бетховен, соната No. 17 "Буря", соч. 31 No. 2. Части [I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1509) и [II](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1510) | Breitkopf & Haertel, 1862-1865 |
| 227, 228 | Бетховен, [соната No. 32 до минор, соч. 111, I](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1022) и [прелюдия фа минор, WoO 55](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=939) | Breitkopf & Haertel, 1862-1865 |
| 229, 230 | Бетховен, [шесть вариаций ре мажор, соч. 76](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=934) и [семь вариаций до мажор, WoO 78](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1024) | Breitkopf & Haertel, 1862-1865 |
| 231 | [Гендель, сонатина ля минор, HWV 584](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=169) | Edition Schott, 1930. Атрибуция спорна |
| 232 | [Скарлатти, соната до мажор](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=139) | Bartholf Senff, 1880-е |
| 233 | [К. Ф. Э. Бах, рондо ми-бемоль мажор, H. 288](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=177) | J. Maho, 1870-е |
| 234 | [Клементи, сонатина до мажор, соч. 36 No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=804) | Sonatina Album, Schirmer, 1893 |
| 235 | [Брамс, вальс соль мажор, соч. 39 No. 10](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2164) | J. Rieter-Biedermann, ок. 1866 |
| 236 | [Мендельсон, песня без слов "Беспокойство"](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=989) | Novello, Ewer & Co., ок. 1880 |
| 237 | [Моцарт, фуга ми-бемоль мажор, KV 153 (375f)](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=424) | Breitkopf & Haertel, 1878-1887. Завершил Симон Зехтер |

В издании Schott [сонатина ля минор](231.pdf) завершает подборку Эйлсфордских пьес. В [указателе по каталогу HWV](https://www.pianolibrary.org/composers/handel/works-by-baselt-catalogue/) отмечено сомнительное авторство и приведён второй номер HWV Anh. B 625. В записи каждый раздел звучит один раз.

В [сонатине Клементи](234.pdf) наборщика Брайана Руда три части. Для повторной сборки скачайте [исходный архив MIDI](https://www.mutopiaproject.org/ftp/ClementiM/O36/sonatina-1/sonatina-1-mids.zip) и выполните в этом каталоге `python3 assemble_clementi.py sonatina-1-mids.zip 234.mid`. [Скрипт](assemble_clementi.py) сверяет контрольную сумму, сохраняет темпы и все 1 138 нот, добавляет финальные паузы по партитуре и по одному такту тишины между частями. Andante начинается на втором листе в 1:00. Vivace начинается там же в 1:52,826 и переходит на третий лист в 2:09,701.

В PDF No. 123, 124 и 126 напечатано имя И. С. Баха. В [указателе IMSLP](https://imslp.org/wiki/List_of_works_by_Johann_Sebastian_Bach) авторство Баха для всех трёх номеров указано как сомнительное. Витрина даёт пояснение при раскрытии источника и показывает "Неизвестный автор". Дата и издатель сверены по [описанию тома 43.2](https://imslp.org/wiki/Notebook_for_Anna_Magdalena_Bach_%28Bach%2C_Johann_Sebastian%29).

Гендель, No. 125, образует пару с [Менуэтом I ре минор, No. 53](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=157). У [ещё одного менуэта ре мажор, No. 77](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=161) другие начало и длина. В каталоге сохранены три самостоятельные пьесы.

В обоих менуэтах BWV Anh. 114 и 115 в PDF сохранено имя Баха и указана атрибуция Петцольду. Витрина следует атрибуции [Нидерландского баховского общества](https://www.bachvereniging.nl/en/bwv/bwv-114-115-anhang). Начальную сложность подтверждают оценки Henle для [менуэтов Петцольда](https://www.henle.de/us/Notebook-for-Anna-Magdalena-Bach/HN-1349) и [KV 2 Моцарта](https://www.henle.de/en/Easy-Piano-Pieces-Classical-and-Romantic-Period-Volume-I/HN-134).

В заголовке PDF No. 178 перед номером 691 стоит "Anh.". В каталоге использован номер [BWV 691 из справочника Нидерландского баховского общества](https://www.bachvereniging.nl/en/bwv/bwv-691). Исходный PDF сохранён без правок.

Для этюда Шопена соч. 25 No. 2 в архиве A4 выбрана версия `a4-PS-chopin-25-02-i-a4.pdf` с указаниями аппликатуры и педали. MIDI взят из той же карточки.

## Упражнения Черни

[Первые 19 упражнений](http://127.0.0.1:8080/?collection=czerny-821) из соч. 821 идут по порядку. Каждое занимает один лист. В No. 2 начните с левой руки, в No. 11 обратите внимание на октавы. В No. 14 шестнадцать тактов в размере 3/8. Название "Восьмитактовые упражнения" относится ко всему сборнику.

Для No. 5, 7, 9, 11, 12, 14, 16 и 17 плеер добавляет динамику к ровным по громкости записям. В остальных новых номерах сохранены исходные изменения громкости.

## Рояль и повторы

В заголовке [122.pdf](122.pdf) написано "4. Satz". Издание содержит все четыре страницы финала Presto. У Бетховена весь файл [121.pdf](121.pdf) занимает третья часть сонаты, 16 страниц. На титульных страницах и в результатах поиска указаны части.

В обоих MIDI каждая атака имеет одну и ту же максимальную силу 127. Для встроенного плеера [редакторские кривые](../../../internal/media/finale.go) передают тихую линию в октавах у Шопена, контраст вступления и пассажей у Бетховена и выход к Presto. Это интерпретация Pianoforma. Моменты атак и снятий, высоты и темп сохранены. У Шопена каналы правой и левой руки перенумерованы для раздельного воспроизведения. Джоплин уже содержит 15 разных значений силы, запись звучит с исходными параметрами. Экспорт PDF и MIDI во всех трёх случаях побайтово соответствует скачанным файлам Mutopia.

В [таблице перелистывания](../../guides.json) каждой паре времени и страницы соответствует начало раздела записи. Единица времени - миллисекунда. Сначала по PDF проверены начальные такты страниц, затем они сопоставлены с развёрнутыми повторами и вольтами в исходниках LilyPond того же издания.

| No. | Первые такты печатных страниц | Возвраты в записи |
|---|---|---|
| 120 | 1, 17, 40, 65 | В 0:24 на первую страницу и в 2:00 на третью. |
| 121 | 1, 27, 47, 67, 90, 110, 130, 152, 177, 211, 235, 255, 277, 300, 323, 348 | В 4:34,925 к такту 118 на шестую страницу и в 7:30,603 к Presto на четырнадцатую. |
| 122 | 1, 16, 37, 58 | Четыре страницы подряд. |
| 149 | 1, 25 | Увертюра. До перелистывания размер меняется с 4/4 на 6/8. |
| 153 | 1, 31 | Концерт. Две страницы подряд. |
| 155 | 1, 27 | Аллегро. Две страницы подряд. |
| 159 | 1, 29 | Ария с вариациями. Две страницы подряд. |
| 160 | 1, 15 | Аллеманда. Учтён затакт в одну шестнадцатую. |
| 163 | 1, 13, 25 | Инвенция No. 2 начинается с паузы. |
| 164 | 1, 36 | No. 3. Учтён затакт в одну восьмую. |
| 165 | 1, 41 | No. 4. Две страницы подряд. |
| 166 | 1, 13, 27 | No. 5. Три страницы подряд. |
| 167 | 1, 13 | No. 7. Две страницы подряд. |
| 168 | 1, 19 | No. 8 начинается с паузы. |
| 169 | 1, 25 | No. 10. Через перелистывание тянется нота одного голоса. |
| 170 | 1, 13 | No. 11. Через перелистывание тянется нота одного голоса. |
| 171 | 1, 14 | No. 13. Две страницы подряд. |
| 172 | 1, 7, 14 | No. 14. Три страницы подряд. |
| 173 | 1, 14 | No. 15. Перед новой фразой на втором листе плеер смягчает звучание. |
| 175 | 1, 40 | Прелюдия ре минор. Две страницы подряд. |
| 176 | 1, 15 | Прелюдия фа мажор. Две страницы подряд. |
| 179 | 1, 58, 113 | Гайдн, Hob. XVI:27, I. |
| 180 | 1, 73, 144 | Гайдн, Hob. XVI:27, III. Переход на второй лист по затакту. |
| 181 | 1, 43, 80, 123 | Гайдн, Hob. XVI:28, I. |
| 182 | 1, 74, 162 | Гайдн, Hob. XVI:28, III. |
| 183 | 1, 47 | Кулау, соч. 20 No. 1, I. |
| 184 | 1, 40, 81, 124 | Кулау, соч. 20 No. 1, III. |
| 185 | 1, 23, 50, 76, 98, 123, 153, 177 | Моцарт, KV 457, I. |
| 186 | 1, 37, 78, 118, 163, 200, 244, 289 | Моцарт, KV 457, III. На листе 7 учтены две четвертные паузы. |
| 187 | 1, 30, 62, 98, 127, 163, 194 | Бетховен, соч. 79, I. На листе 7 переход к форшлагу. |
| 188 | 1, 24, 51, 82, 109 | Бетховен, соч. 79, III. |

В [экспромтах D 935](http://127.0.0.1:8080/?collection=schubert-d935) Шуберта 52 страницы. В первом и четвёртом экспромтах они идут подряд. Во втором после листа 2 запись возвращается на первый лист в 1:53,317. В третьем на десять страниц приходится 18 переходов с учётом начала записи. При переходе со страницы для второго прохода выбирайте более позднее время.

В сонатах Бетховена No. 6, 24 и 27 суммарно 59 листов. Во второй части сонаты No. 24 переход на девятый лист следует за каденцией в 2:48,047. Во второй части сонаты No. 27 переход на последний лист приурочен к атаке после пауз в 7:21,666. Запись этой части сохраняет исходную динамику.

В изданиях ХТК No. 208-219 проверены 16 переходов между 28 страницами. У BWV 853 в прелюдии шесть бемолей, в фуге шесть диезов. Раздельное прослушивание голосов доступно в фуге BWV 855 и прелюдиях BWV 856 и 861.

В первой части [сонаты No. 32](227.pdf) на повторе запись возвращается с листа 7 на лист 2 в 2:54,808. В вариациях соч. 76 и WoO 78 наборщик записал каждый раздел один раз. В первой части "Бури" листы 5 и 9 открываются на первых новых атаках после залигованных аккордов. В Adagio сохранена динамика исходного MIDI.

[Тест](../../../internal/media/finale_test.go) сверяет контрольные суммы, события и привязку переходов к атакам. При смене источника нужно заново сопоставить страницы, повторы и партии.

В [двух пьесах Шумана](../../../internal/media/schumann.go) при заполнении демонстрационного каталога плеер получает отдельную динамику для верхнего голоса, баса и внутренних голосов. Уровень мелодии учитывает удерживаемые клавиши верхнего стана. У No. 19 на такте 20 начинается второй лист. Границы [упражнений](../../guides.json) привязаны к исходному времени MIDI, скачиваемые файлы не меняются.

В [девяти миниатюрах](../../../internal/media/miniatures.go) сила нажатия зависит от фразы и доли такта. В записях No. 53, 106-108 и 123-126 исходная сила одинакова на каждой ноте. В BWV Anh. 116 бас отвечает мелодии в чётных тактах начала, в мюзете скачки по октавам звучат тише мелодии. В упражнении Черни No. 127 учтены crescendo с третьего такта и forte с пятого. Редакция меняет только силу атак в плеере. [Тесты](../../../internal/media/miniatures_test.go) сверяют события с оригиналом и проверяют десять упражнений по тактам.

## Как читать уровни

| Значение `level` | Ориентир при разучивании | Пример |
|---|---|---|
| 1 - Начальный | Короткие фразы, простое сопровождение или два ясно различимых голоса | [Старинная французская песенка](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2080) |
| 2 - Средний | Смена позиций, подвижный аккомпанемент, самостоятельное движение рук | [К Элизе](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931) |
| 3 - Сложный | Беглые пассажи, многоголосие, широкие скачки либо требовательная к балансу и педали фактура | [Лунный свет](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1778) |

Уровень оценивает всё издание, в том числе самые трудные такты. В каталоге каждая пьеса встречается один раз. Для частей сонат в названии указана конкретная часть.
