# BookmarkHub — plan rozwoju na 90 dni

Propozycja z 13 grudnia 2026. Punktem wyjścia są aplikacja 1.4.0 i rozszerzenie Chrome 1.1.2. Numery kolejnych wydań i terminy są orientacyjne. Każdy etap kończy się decyzją opartą na wyniku testu.

## Kierunek produktu

Użytkownik z setkami zakładek na X chce szybko odnaleźć materiał, nawet jeśli pamięta tylko fragment tekstu lub powód zapisania. Najpierw budujemy pewność, że import się udał. Potem ułatwiamy odnalezienie i ponowne wykorzystanie treści. Dopiero po sprawdzeniu tego scenariusza rozszerzamy źródła danych.

Przykład docelowego doświadczenia. Po imporcie 1200 wpisów użytkownik otwiera ostatnią partię, znajduje poradnik, dopisuje „do projektu w piątek” i za tydzień znajduje go po tej notatce. Wszystko działa bez konta i wysyłania treści do zewnętrznego modelu.

## Dni 1–7 · Obserwacja i porządek

- Po pierwszym tygodniu porównać nowe opinie ze sklepu, dobrowolne zgłoszenia i kody Sentry. Wcześniejszy audyt wskazywał na brak widocznego wyniku importu. Sprawdzić, czy ten sam objaw występuje na 1.1.2. Przy zgłoszeniach pytać o wersję, etap i kroki odtworzenia, bez prywatnej biblioteki.
- Brak zdarzeń nie oznacza braku problemów. Zgoda jest dobrowolna, błędy X wymagają otwartej zarejestrowanej karty aplikacji, a serwer ogranicza powtórzenia tego samego kodu przez 30 sekund. Brakuje liczby wszystkich prób. Nie wyliczać z tych zdarzeń odsetka udanych importów ani liczby użytkowników.
- Osobno od funkcji produktu zweryfikować [PR 13](https://github.com/breathworklabs/bookmarkhub/pull/13) i [PR 12](https://github.com/breathworklabs/bookmarkhub/pull/12). Sprawdzić dostęp do Cloudflare, zgodność istniejących linków, limity równoległych otwarć i cofanie udostępnienia przez właściciela. Wdrożenie serwera i test zgodności poprzedzają zmianę klienta. Przed rozbudową udostępniania zamknąć te ryzyka.
- Porównać PR-y 8–11 z aktualnym masterem i testami. Starsze listy zadań częściowo opisują stan sprzed wydania 1.4.0. Nie scalać powtórnie istniejących poprawek.
- Każdy potwierdzony przypadek utraty danych, naruszenia prywatności albo całkowitej blokady importu ma pierwszeństwo przed nowymi funkcjami.

## Dni 8–30 · 1.5 — Gdzie są moje zakładki?

**Pierwsza zmiana do realizacji** — trwały wynik ostatniego importu z X w aplikacji webowej.

1. W chwili udanego zapisu powiązać wynik importu z identyfikatorami dodanych i zaktualizowanych wpisów. Przechowywać lokalnie tylko ostatnią partię, bez drugiej kopii treści. Po ponowieniu tej samej operacji zachować poprzedni wynik. Przy czyszczeniu i zastąpieniu biblioteki usunąć nieaktualne powiązania.
2. Po powrocie do biblioteki wyświetlić zamykane podsumowanie w treści strony. Przykład dla 100 pobranych pozycji — 82 dodane, 6 zaktualizowanych, 12 duplikatów pominiętych. Osobno wykazać materiały niedostępne na X. Pokazać przycisk „Pokaż 88 wpisów”. Przy samych duplikatach wyjaśnić, że wpisy już są w bibliotece.
3. Otworzyć wynik niezależnie od aktywnego filtra, z opcją powrotu do poprzedniego widoku. Nie przywracać usuniętych wpisów. Po odświeżeniu wynik nadal dostępny z historii importu.
4. Dla niepowodzeń zapisu i połączenia pokazać jedną konkretną czynność naprawczą. Umożliwić skopiowanie lokalnego kodu problemu również przy wyłączonej diagnostyce. Nie wysyłać zgłoszenia automatycznie bez zgody.

**Test wydania** — świeży profil, aktywny filtr, ponowiony import, same duplikaty, pełna pamięć, restart, import 3000 pozycji, odtworzenie kopii i dwie karty. Po nieudanym zapisie nie może pojawić się potwierdzenie sukcesu. W próbie z pięcioma osobami co najmniej cztery powinny odnaleźć świeżo dodany wpis w 30 sekund od zakończenia importu bez podpowiedzi. To kryterium testu użyteczności, nie prognoza dla całej populacji.

**Zakres techniczny** — rozpocząć od src/lib/extensionImport.ts, src/components/ExtensionImport.tsx i src/components/XBookmarkManager.tsx. Aktualnie szczegółowe podsumowanie znika po 2,2 s. Najpierw wykorzystać istniejący protokół rozszerzenia. Wydanie Chrome tylko wtedy, gdy test wykaże brak wymaganych danych.

## Dni 31–60 · 1.6 — Odnalezienie materiału po czasie

- Dodać prywatną notatkę „Dlaczego zapisuję?” i wyszukiwanie po jej treści, pełnym adresie i opisie. Wykorzystać istniejące filtry i widoki. Po edycji zmiana musi być od razu widoczna w wyszukiwarce.
- Zachować notatkę przy ponownym imporcie i aktualizacji wpisu z X. Uwzględnić ją w prywatnej kopii. Wykluczyć ją z udostępniania, raportów diagnostycznych i eksportów publicznych. Sprawdzić faktyczną treść wysyłanych danych.
- W małym prototypie zaproponować „Wróć do 5 zapisanych” z nieprzeczytanych materiałów starszych niż tydzień. Użytkownik może przeczytać, odłożyć lub ukryć propozycję. Bez powiadomień i e-maili.

**Test wydania** — po tygodniu uczestnicy szukają trzech konkretnych materiałów w tej samej bibliotece. Porównać czas i skuteczność z wersją wyjściową. Cel to mediana czasu krótsza o 25% bez spadku skuteczności. Przy 50 tys. wpisów porównać opóźnienie wpisywania na tym samym sprzęcie. Zostawić przegląd tygodniowy tylko wtedy, gdy użytkownicy faktycznie do niego wracają w drugim tygodniu.

## Dni 61–90 · 1.7 — Drugie źródło, jeśli jest potrzebne

Zapytać uczestników, czego ostatnio szukali poza BookmarkHub. Jeżeli co najmniej trzy z pięciu osób regularnie przełączają się między X a zakładkami przeglądarki, dokończyć import HTML z Chrome. W przeciwnym razie przeznaczyć etap na najczęściej powtarzający się problem z odnajdywaniem treści.

- W lokalnym katalogu istnieją niezatwierdzone parser, hook i przykładowy plik. Sprawdzić je przed wykorzystaniem. Zastąpić pętlę pojedynczych zapisów zweryfikowanym zapisem wsadowym. Nie wymagać dodatkowych uprawnień rozszerzenia.
- Pokazać podgląd folderów, mapowanie na kolekcje, duplikaty i pominięcia. Odrzucać niedozwolone adresy i traktować zawartość pliku jako niezaufany tekst. Pozwolić anulować przed zapisem.
- Przed zatwierdzeniem wykonać kopię. Cofanie ograniczyć do konkretnej partii, bez usuwania wcześniejszych pozycji i późniejszych edycji. Jeśli bezpieczne cofanie nie jest gotowe, pierwszą wersję ograniczyć do dodawania nowych pozycji.

**Test wydania** — 10 tys. pozycji, zagnieżdżone foldery, znaki spoza ASCII, uszkodzony plik, dwukrotny import, brak miejsca i restart. Powtórzenie w trybie pomijania duplikatów nie zwiększa liczby wpisów.

## Jak podejmować decyzje

Co tydzień zapisać jeden krótki przegląd w prywatnych notatkach projektu.

| Pytanie | Źródło | Decyzja |
|---|---|---|
| Czy import nadal sprawia wrażenie pustego? | Opinie, zgłoszenia, test świeżego profilu | Odtworzyć na wskazanej wersji i dodać test regresji |
| Czy łatwiej odnaleźć materiał? | Czas i wynik zadań na danych testowych | Rozwinąć najlepszy wariant lub uprościć widok |
| Czy użytkownicy chcą drugiego źródła? | Pięć krótkich rozmów o ostatnim użyciu | Import HTML albo kolejna iteracja wyszukiwania |
| Czy analiza błędów wymaga automatyzacji? | Czas ręcznej analizy i różnorodność zgłoszeń | Rozważyć pilotaż dopiero przy powtarzalnym nakładzie pracy |

Na razie pozostawić budżet API 100 USD bez zmian. Do weryfikacji pomysłów wystarczą dane testowe, krótkie rozmowy i ręczna analiza błędów. W dokumentacji publicznej zweryfikować zapowiedzi „coming soon” dla AI i wyszukiwania semantycznego. Synchronizację w chmurze, indeksowanie przez zewnętrzne modele i funkcje zespołowe ocenić osobno po tych trzech etapach.
