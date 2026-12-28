puts "plain"
puts "$name and ${other name} and $ns::name($i)"
puts "a \"quote\", \$5, \n, \x41, \u00e9, \101"
puts "call [f $a "inner [g {x}]" ] end"
puts "two
lines"
puts "continued \
    line"
puts {no "string" of its own: "$a"}
puts [f "a"]
if {$a eq "x" || $a=="y"} {}
f {*}"a b"
string map {{"} {}} $a
regexp {[^"]+} $a
puts a"b
puts done
puts "a brace { and # and if"
puts ""
regexp {":\s*[\{\[]$a} $b
puts {"two" " quotes"}
