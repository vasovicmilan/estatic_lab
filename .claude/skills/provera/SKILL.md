---
name: provera
description: Pokreće linter, proveru tipova i testove projekta paralelno i sažima rezultat. Koristi na kraju izmene koda i pre commita; argument "sve" dodaje E2E testove u pregledaču.
argument-hint: "[brzo|sve]"
---
# Provera projekta

1. Pokreni `bash .claude/skills/provera/run.sh brzo`, sa vremenskim ograničenjem od 10 minuta. Ako je traženo „sve“ ($ARGUMENTS), pokreni `bash .claude/skills/provera/run.sh sve`.
2. Pokreni i `git diff --check`.
3. Ako nešto padne, otvori log iz ispisa i nađi uzrok pre nego što išta ponoviš.
4. Nove primedbe lintera i tipova ispravi u kodu. Ne gasi pravilo i ne pokreći `--update` da bi provera prošla.
5. Javi koliko je prošlo i palo po vrsti, šta je uzrok pada i koji izmenjeni fajlovi diraju novac, dozvole, prijavu ili zakazivanje.

Ne komituj. Skripta koristi samo test podešavanja.
