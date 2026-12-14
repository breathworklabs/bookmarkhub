# BookmarkHub — dlaczego po imporcie nic nie widać

13 grudnia 2026. [Opinie Chrome Web Store](https://chromewebstore.google.com/detail/bookmarkhub-twitter-bookm/dcaiaejmmijbpojelegojkihaegchnak/reviews) pokazują 2,2/5. Głosy 1, 1, 2 i 5 dają średnią 2,25. W trzech negatywnych recenzjach (2 lutego, 3 maja i 1 lipca) powtarza się brak widocznych zakładek po imporcie. Majowa recenzja potwierdza, że licznik działał. Lutowa zgłasza też odrzucenie eksportu demo. Nie znamy stanu przeglądarek autorów.

## Stan po poprawkach lokalnych

Aplikacja i rozszerzenie 1.1.0 są przygotowane do wspólnego wydania. Poniższy audyt opisuje stan **przed** zmianami. Najpierw wdrożyć aplikację z obsługą protokołu 2. Wersja 1.0 nadal korzysta ze starej ścieżki i limitów pamięci. Przed aktualizacją wpisu w sklepie sprawdzić również rzeczywiste konto testowe X, ponowne otwarcie biblioteki, eksport i przywrócenie. Nowy manifest rozszerzenia dodaje unlimitedStorage na czas przechowywania pobranych stron. Nie publikowano żadnych zmian.

- Aplikacja pomija stronę powitalną podczas importu. Pokazuje liczniki, błędy i ponowienie. Przy błędzie zapisu można pobrać otrzymane wpisy. Zwykłe małe biblioteki pozostają w localStorage. Przy dużym rozmiarze lub odmowie zapisu aplikacja zapisuje bibliotekę w IndexedDB, sprawdza odczyt i zmienia wskaźnik. Kopię przenosi się przez eksport w aplikacji. Sam plik zawierający zawartość localStorage nie wystarczy.
- Rozszerzenie zapisuje kolejne strony X z kursorem. Po przerwaniu można wznowić albo odrzucić niedokończone pobieranie. Aplikacja potwierdza zapis przed zwolnieniem bufora. Do czasu potwierdzenia używać tego samego profilu i konta X.
- Włączono wcześniejsze lokalne poprawki migracji, odzyskiwania uszkodzonego zapisu i pełnych kopii. Import z pliku zgłasza błędy. Widoki i kategorie tagów są uwzględniane w kopii. Weryfikacja obejmowała eksport 25 rekordów demo, serializację, walidację, wyczyszczenie i odtworzenie w teście jednostkowym.
- TypeScript i build przeszły. Lint ma 22 istniejące ostrzeżenia. Vitest zaliczył 1049 testów, 6 pominięto. Wszystkie 9 scenariuszy extension-import.spec.ts przeszło w Chromium. Dodatkowo scripts/test-extension-import.mjs załadował rozpakowany ZIP 1.1.0 i lokalny build w świeżych profilach. Przy 2 wpisach wymuszono błąd zapisu, ponowienie i powtórny import duplikatów po ustawieniu źródła file. Przy 3000 wpisów przerwano odpowiedź X po pierwszej stronie, wznowiono import i sprawdzono bibliotekę po odświeżeniu. Odpowiedzi X były symulowane. Nie wykonano całego zestawu E2E.

## Co udało się odtworzyć przed poprawkami

Chrome, osobne profile testowe, publiczna strona bookmarkhub.app, skrypt bookmarkhub-bridge.js z paczki sklepowej 1.0.0. Symulowane chrome.storage i dane wejściowe po pobraniu z X. Start pod /?import=twitter&count=1. Parametr count pozostawał równy 1 również w próbie obciążeniowej. Wynik po około 8 sekundach.

| Warunek | Wynik | Kryterium poprawki |
|---|---|---|
| Pierwsza wizyta, jeden wpis | W localStorage jest 1 wpis, rozszerzenie wyczyściło bufor, ekran pozostaje pod /welcome. Dopiero Get Started pokazuje wpis. | Bez kliknięcia widać zaimportowany wpis i podsumowanie. |
| Pusta biblioteka z appState.lastImportSource ustawionym na file | 0 wpisów, bufor pozostaje. | Ręczny import z X oferuje scalenie i zachowuje zawartość pliku. |
| 3000 sztucznych wpisów po 2000 znaków treści plus pozostałe pola | QuotaExceededError w konsoli, 0 zapisanych, bufor pozostaje. | Widoczny błąd, opcja pobrania danych i ponowienia bez skanowania. |

Wielkość wpisów ma znaczenie. 3000 nie jest ustalonym limitem zakładek. Nie testowano zalogowanego X, kompletnego przebiegu z zainstalowaną wtyczką ani rzeczywistych danych użytkownika.

## Kolejność napraw

1. **Aplikacja, pierwsza wizyta.** src/App.tsx:115 przekierowuje pustą bibliotekę na /welcome zanim zakończy się synchronizacja. src/hooks/useInitializeApp.ts:120 prosi o dane po 1,5 s, a przejście na inną trasę może wcześniej usunąć nasłuchiwanie. Zatrzymać przekierowanie dla jawnego importu. Pokazać oczekiwanie, sprawdzić faktyczny zapis i po powodzeniu otworzyć bibliotekę bez parametru import. Po przekroczeniu czasu dać ponowienie i pomoc. Zachować zwykłą stronę powitalną dla pozostałych wizyt.
2. **Rozszerzenie i aplikacja, wynik operacji.** W direct-import/content-scripts/twitter-api-client.js:533 baner sukcesu i otwarcie strony wyprzedzają potwierdzenie zapisu. background/service-worker.js:54 zwraca sukces bez sprawdzenia chrome.runtime.lastError. content-scripts/bookmarkhub-bridge.js:60–78 oraz 126 pomija część synchronizacji po cichu, a po błędzie zapisu obsługa SYNC_NOW może nadal zgłosić sukces. Rozdzielić pobranie, zapis i wyświetlenie. Powiązać wynik z konkretną próbą, podać liczbę dodanych, pominiętych i błędnych wpisów. Zachować paczkę do potwierdzenia. Obsłużyć starsze rozszerzenie podczas wdrażania.
3. **Większe biblioteki.** Najpierw obsłużyć brak miejsca w obu magazynach. Docelowo przenieść wpisy do IndexedDB, przesyłać partiami, wznawiać po przerwaniu. Zachować starą bazę do sprawdzenia migracji. Zmienić oba projekty razem, bo obecne rozszerzenie zapisuje cały dokument aplikacji bezpośrednio.
4. **Ustawienia.** src/store/settingsStore.ts:238 zapisuje extensionSettings.state.extension, bridge:30 czyta extensionSettings.extension. W efekcie np. domyślne tagi mogą zostać pominięte. Końcowa deduplikacja usuwa duplikaty nawet przy keep-both. Testować wszystkie trzy tryby, zachowanie własnych tagów i ponowny import tej samej paczki. Odróżnić ręczny import od automatycznego po wyczyszczeniu danych.
5. **Komunikaty na X.** popup/popup.js zapowiada automatyczny start po przewinięciu. twitter-api-client.js:164 wymaga Start Import. Postęp rośnie o 5 punktów na zapytanie bez znajomości łącznej liczby. Pokazywać liczbę pobranych wpisów. Parser od linii 385 traktuje brak oczekiwanej struktury jak pustą listę. Rozróżnić błąd odpowiedzi, pustą bibliotekę i częściowe pobranie. Sprawdzić na koncie testowym przed wydaniem.
6. **Kopie i odzyskiwanie.** W lokalnym teście 25 wpisów mockBookmarks po createBookmark, exportData i serializacji JSON przeszło validateImportData. Nie potwierdza to całej ścieżki z interfejsu ani historycznej wersji. Dodać test pobrania i wczytania pliku w czystym profilu oraz porównać treść, tagi i widoki. src/lib/localStorage.ts:565 ignoruje wynik zapisu. Sprawdzić istniejące gałęzie fix/import-write-errors, fix/complete-backup-restore, fix/legacy-migration-data-loss i fix/corrupted-local-storage przed kolejnymi zmianami. Są też osobne gałęzie dotyczące udostępniania.

## Kontrola wydania

Aplikacja lokalna 6a4b081 z istniejącymi zmianami. origin/master 97fa1a7 różni się w README, CODEOWNERS i ustawieniach. Rozszerzenie 67698c6, kod JS direct-import zgodny z pobraną paczką sklepową. README opisuje przewijanie DOM, wydany kod korzysta z GraphQL. Wersja cookies-version jest osobnym wariantem.

TypeScript bez błędów, lint 22 ostrzeżenia, Vitest 1026 zaliczonych, 6 pominiętych. Pełnego E2E nie uruchamiano. tests/e2e/extension-import.spec.ts:566–658 czyści pamięć przy każdym załadowaniu, wstawia dane ręcznie i wysyła źródło x-bookmark-extension. Aplikacja oczekuje x-bookmark-manager-extension. Dodać do CI test z rzeczywistą paczką rozszerzenia i kontrolowaną odpowiedzią X. Obowiązkowo sprawdzić pierwszą wizytę, powrót, dwa otwarte okna, same duplikaty, wcześniejszy plik, brak miejsca oraz ponowienie. Wynik sprawdzać na ekranie i po ponownym otwarciu strony.
