# Przegląd projektu — TODO

Przegląd statyczny i uruchomienie lokalnych kontroli, 5 grudnia 2026. Lista opisuje również zagrożenia wynikające z kodu, których nie odtwarzano w przeglądarce ani na produkcji. Istniejące niezacommitowane zmiany były częścią przeglądanego stanu.

## Wysoki priorytet — dane i udostępnianie

- [ ] **Zabezpieczyć migrację starego localStorage przed utratą danych.** W `src/lib/localStorage.ts:184` wynik `setStorage` jest ignorowany, a stare klucze są usuwane także po nieudanym zapisie. Usuwać stare dane dopiero po potwierdzonym zapisie i odczycie nowej wersji; dodać test błędu zapisu i przekroczenia limitu.
- [ ] **Nie ukrywać błędów podczas importu.** `src/lib/localStorage.ts:565` ignoruje wynik zapisu zakładek i metadanych, więc import może zakończyć się pozornym sukcesem. W `src/store/bookmark/actions/dataManagement.ts:82` błędy pojedynczych zakładek są jedynie logowane. Zgłaszać nieudany zapis, a przy częściowym imporcie pokazać liczbę i przyczyny pominięć; przetestować pełną pamięć i niedostępne localStorage.
- [ ] **Uzupełnić kopię zapasową o dane organizacyjne.** `src/lib/localStorage.ts:533` eksportuje zakładki i metadane, natomiast widoki i kategorie tagów mają osobny zapis (`src/store/viewStore.ts:15`, `src/store/tagCategoriesStore.ts:38`). Przy przeniesieniu na inną przeglądarkę sama kopia zakładek nie odtworzy całej organizacji. Zaprojektować wersjonowany eksport i odtwarzanie widoków, kategorii i potrzebnych ustawień, z kompatybilnością starych plików.
- [ ] **Nie nadpisywać uszkodzonych danych pustym stanem.** `src/lib/localStorage.ts:101` po błędzie parsowania zwraca pustą strukturę; kolejny zapis może zastąpić pierwotną zawartość. Zablokować zapis, zaoferować odzyskanie lub pobranie surowych danych i poinformować użytkownika; dodać test uszkodzonego JSON-a.
- [ ] **Oddzielić uprawnienie do cofnięcia udostępnienia od publicznego linku.** `workers/share-api/src/index.ts:287` usuwa kolekcję na podstawie samego ID, które jest częścią linku: każdy odbiorca znający link może wysłać DELETE. Wprowadzić osobny sekret właściciela, przechowywać jego hash i wymagać go przy usunięciu; uwzględnić migrację istniejących linków.
- [ ] **Naprawić egzekwowanie limitu otwarć.** `workers/share-api/src/index.ts:215` wykonuje osobne odczyt, inkrementację i zapis w KV; równoległe żądania mogą odczytać ten sam licznik i przekroczyć limit. Użyć mechanizmu z atomową aktualizacją licznika i dodać test równoległych żądań. Sprawdzić również zachowanie tuż przed wygaśnięciem przy aktualizacji TTL.

## Średni priorytet

- [ ] **Zweryfikować cykl życia trybu demo.** `src/store/bookmark/actions/dataManagement.ts:140` zapisuje dane demo do tego samego magazynu co rzeczywiste, a `exitDemoMode` w linii 192 czyści tylko stan aplikacji. Sprawdzić scenariusz wyjścia i ponownego uruchomienia; odizolować dane demonstracyjne i dodać test, że nie mieszają się z prawdziwymi.
- [ ] **Przyspieszyć import większych zbiorów.** Import X zapisuje zakładki pojedynczo (`src/store/bookmark/actions/dataManagement.ts:82`), a każdy zapis odczytuje i serializuje całą kolekcję (`src/lib/localStorage.ts:119`, `:306`). Dodać zapis wsadowy i zmierzyć czas oraz zużycie pamięci dla większych plików, z obsługą limitu pamięci.
- [ ] **Wzmocnić walidację i ograniczenia API udostępniania.** `workers/share-api/src/index.ts:138` rzutuje JSON na typ TypeScript, lecz nie sprawdza typów tablic ani zakresów `expiryDays` i `maxAccess`; niepoprawne dane mogą prowadzić do 500. Dodać walidację schematu, limit rozmiaru żądania i ochronę przed nadużyciami, a błędy wejścia zwracać jako 400.
- [ ] **Uzgodnić komunikaty o prywatności z faktycznymi funkcjami.** README deklaruje, że dane nigdy nie opuszczają urządzenia i nie ma analityki; udostępnianie wysyła wybrane zakładki do API (`src/components/modals/ShareViewModal.tsx:80`), a opcjonalny Sentry może zbierać ślady i nagrania sesji (`src/main.tsx:7`). Opisać wyjątki i konfigurację, sprawdzić politykę prywatności oraz faktyczne ustawienia produkcji.
- [ ] **Dodać testy serwera udostępniania do CI.** `workers/share-api/package.json` nie zawiera skryptu testowego, a `.github/workflows/test.yml` sprawdza aplikację główną. Objąć testami tworzenie, pobieranie, wygaśnięcie, limit dostępu, uprawnienie do usunięcia i błędne dane; uruchamiać je w CI.
- [ ] **Poprawić obsługę wyniku eksportu.** `exportBookmarks` przechwytuje błąd bez ponownego zgłoszenia (`src/store/bookmark/actions/dataManagement.ts:17`), podczas gdy ustawienia po `await` wyświetlają komunikat sukcesu (`src/components/SettingsPage.tsx:127`). Przekazywać wynik lub ponownie zgłaszać wyjątek, by nie pokazywać sukcesu po błędzie.

## Niższy priorytet

- [ ] **Uporządkować ostrzeżenia lint.** Obecnie 22 ostrzeżenia, w tym brakujące zależności hooków w `src/components/modals/ModalProvider.tsx` i `src/hooks/useSmartTagging.ts`. Najpierw sprawdzić wpływ na aktualność danych w callbackach, następnie pozostałe ostrzeżenia typów i składni.
- [ ] **Zaktualizować README.** Deklaruje React 18, choć `package.json` zawiera React 19; opisuje też nieistniejący skrypt `test:watch`. Zweryfikować instrukcje uruchomienia, obsługiwane przeglądarki i aktualny zakres eksportu.

## Wykonane kontrole

- `npm run typecheck` — poprawnie.
- `npm run lint` — bez błędów, 22 ostrzeżenia.
- `npm test -- --run` — 46 plików testowych, 1026 testów poprawnych, 6 pominiętych.
- Testów E2E, wdrożenia i rzeczywistego zachowania usług produkcyjnych nie sprawdzano.
