# AtomicJourney

Reto de dos personas hasta el 31 de marzo de 2027: peso y fotos cada día, comparativas y descalificación si alguien pasa más de 7 días sin registrar nada.

Es una web estática (HTML, CSS y JavaScript, sin compilación) en GitHub Pages, con Supabase para cuentas, datos y fotos.

## Puesta en marcha

### 1. Supabase

1. **SQL Editor**: pega todo [supabase/schema.sql](supabase/schema.sql) y pulsa Run. El reto empieza el día en que lo ejecutas.
2. **Authentication > Sign In / Providers**: desactiva "Allow new users to sign up".
3. **Authentication > Users > Add user > Create new user**: crea los dos usuarios con email y contraseña, marcando "Auto Confirm User". Cada uno puede cambiar su contraseña desde "Mi cuenta".

Solo los dos primeros usuarios entran en el reto. Cualquier otra cuenta no ve nada.

### 2. GitHub Pages

En el repositorio, **Settings > Pages**: "Deploy from a branch", rama `main`, carpeta `/ (root)`. Con una cuenta gratuita de GitHub el repositorio tiene que ser público. Las fotos y los pesos no están en el repositorio.

### 3. En el móvil

Abre la web y usa "Añadir a pantalla de inicio" para tenerla como una app.

## Reglas

- Cuenta como registro un peso o al menos una foto.
- Solo se puede registrar o corregir el día de hoy (hora de España). Lo impone la base de datos.
- A partir de 4 días sin registrar sale un aviso; al octavo, descalificación. Es definitiva.
- Gana quien más kilos pierda respecto a su primer peso.

## Ajustes habituales (SQL Editor)

```sql
-- Cambiar las fechas del reto
update challenge set start_date = '2027-01-01', end_date = '2027-03-31';

-- Corregir un peso de otro día
update entries set weight = 82.4
where day = '2026-12-20' and user_id = (select id from profiles where name = 'Nombre');
```

El límite de 7 días está en `AJ.MAX_IDLE`, en [js/logic.js](js/logic.js).

## Probar en local

Abre `index.html?demo` en el navegador para ver la app con datos inventados. `?demo&idle=5` simula que el rival lleva 5 días sin registrar y `?demo&idle=9`, que está descalificado.
