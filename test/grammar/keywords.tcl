proc f {a} {
    if {$a} {
        return 1
    } elseif {$b} {
        break
    } else {
        continue
    }
}
proc ns::f {} {return}
proc $name {} {}
::proc g {} {}
if {1} then {f} else {g}
try {f} on error {} {g} trap X {} {h} finally {i}
switch $a {
    a {f}
    default {error x}
}
foreach x [lmap y $z {next}] {}
while 1 {if 1 {break};continue}
namespace eval ns { variable a }
oo::class create C {
    superclass B
    constructor {} {next}
    method m {} {}
}
set if 1
puts proc
format -if
iffy a
if-not a
if::not a
f \
    if a
f \
if a
expr {$a == 1 && $b != 2 || $c <= 3}
expr {$a eq "x" || $b ne "y"}
expr {$a >= 1}
get_cells -filter ref==x
f a*b - / <
catch {a}
destructor {}
export a
filter a
for {} 1 {} {}
forward a b
global a
mixin a
nextto a
oo::define C {}
oo::objdefine c {}
tailcall a
throw X a
unexport a
uplevel 1 {}
upvar 1 a b
