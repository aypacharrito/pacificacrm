# Run with the path to Pacifica Agent Workspace/Cove Research/train.py.
import ast, pathlib, sys, json, hashlib
source=pathlib.Path(sys.argv[1]).read_bytes()
if hashlib.sha256(source).hexdigest() != '8044e69b5fdee6bda57881c2a175affec80e31b2df3d1be3dcc5d2a1d48abd8b':
    raise SystemExit('Trainer changed. Review the source before updating this pin.')
tree=ast.parse(source)
# Import pure classifier functions only. Never run the original release pipeline.
tree.body=[n for n in tree.body if isinstance(n,(ast.Import,ast.FunctionDef))]
scope={}
exec(compile(tree,sys.argv[1],"exec"),scope)
data=[
 ["compare spreads","spread and fees","net profit","two venues","price difference","costs and slippage","bid ask","paper arbitrage"],
 ["missed leg","partial fill","one side fails","failed execution","unfilled orders","exit loss","unwind exposure","liquidity risk"]]
m=scope["train"](scope["initialize"](data),data,40)
m.update(task="paper review",labels=["Spread","Fill risk"],trainer=hashlib.sha256(source).hexdigest())
pathlib.Path("app/lib/cove-paper.json").write_text(json.dumps(m))
